import {
  findVisibleScrollRoot,
  getBackdropProxyScale,
  paintBackdropStrip,
} from './backdropProxy';

const BAND_EXTRA_PAD = 540;
const SCROLL_WAKE_MS = 500;

export interface DockBackdropBandState {
  bandId: number;
  scrollRoot: HTMLElement | null;
  capturedScrollTop: number;
  lastScrollTop: number;
  lastScrollTime: number;
  scrollVelPerFrame: number;
  overscanTop: number;
  bandHeight: number;
  lastOffsetY: number;
  stripW: number;
  stripH: number;
  isDark: boolean;
  valid: boolean;
}

export interface DockBackdropTimingState {
  dirty: boolean;
  trackUntil: number;
  scrollTrackUntil: number;
  pauseUntil: number;
  lastPassiveCapture: number;
  luma: number;
}

export function createDockBackdropBandState(): DockBackdropBandState {
  return {
    bandId: 0,
    scrollRoot: null,
    capturedScrollTop: 0,
    lastScrollTop: 0,
    lastScrollTime: 0,
    scrollVelPerFrame: 0,
    overscanTop: 0,
    bandHeight: 1,
    lastOffsetY: 0,
    stripW: 1,
    stripH: 1,
    isDark: false,
    valid: false,
  };
}

export interface SampleDockBackdropParams {
  now: number;
  rect: { left: number; top: number; width: number; height: number };
  padX: number;
  padY: number;
  isDark: boolean;
  dockShell: HTMLElement;
  backdropCanvas: HTMLCanvasElement;
  backdropCtx: CanvasRenderingContext2D | null;
  scratchCanvas?: HTMLCanvasElement;
  scratchCtx?: CanvasRenderingContext2D | null;
  band: DockBackdropBandState;
  timing: DockBackdropTimingState;
  canCapture: boolean;
}

export interface SampleDockBackdropResult {
  captured: boolean;
  valid: boolean;
  bandId: number;
  currentScrollTop: number;
  capturedScrollTop: number;
  overscanTop: number;
  bandHeight: number;
  luma: number;
  scaleY: number;
  offsetY: number;
  isScrollingBackdrop: boolean;
  trackingBackdrop: boolean;
}

export function sampleDockBackdropFrame(
  params: SampleDockBackdropParams
): SampleDockBackdropResult {
  const {
    now,
    rect,
    padX,
    padY,
    isDark,
    dockShell,
    backdropCanvas,
    backdropCtx,
    scratchCanvas,
    scratchCtx,
    band,
    timing,
    canCapture,
  } = params;

  const canvasW = rect.width + padX * 2;
  const canvasH = rect.height + padY * 2;
  const isScrollingBackdrop = now < timing.scrollTrackUntil;
  const trackingBackdrop = isScrollingBackdrop || now < timing.trackUntil;
  const backdropReady = isScrollingBackdrop || now >= timing.pauseUntil;

  const stripRect = {
    left: rect.left - padX,
    top: rect.top - padY,
    width: canvasW,
    height: canvasH,
  };
  const activeScrollRoot =
    !timing.dirty && band.scrollRoot && band.scrollRoot.isConnected
      ? band.scrollRoot
      : findVisibleScrollRoot(stripRect, dockShell);
  const currentScrollTop = activeScrollRoot ? activeScrollRoot.scrollTop : 0;
  const dtMs = band.lastScrollTime > 0 ? Math.max(4, now - band.lastScrollTime) : 16;
  const instantVel =
    band.scrollRoot === activeScrollRoot
      ? ((currentScrollTop - band.lastScrollTop) / dtMs) * 16.67
      : 0;
  band.scrollVelPerFrame = band.scrollVelPerFrame * 0.4 + instantVel * 0.6;
  band.lastScrollTop = currentScrollTop;
  band.lastScrollTime = now;

  const bandMatches =
    band.valid &&
    band.scrollRoot === activeScrollRoot &&
    band.stripW === canvasW &&
    band.stripH === canvasH &&
    band.isDark === isDark;

  const scrollDeltaY = bandMatches ? currentScrollTop - band.capturedScrollTop : 0;
  const topRunway = band.overscanTop + scrollDeltaY;
  const botRunway = band.bandHeight - (topRunway + canvasH);
  const leadMargin = Math.max(80, Math.min(200, Math.abs(band.scrollVelPerFrame) * 3.5));

  let bandOutOfBounds = !bandMatches;
  if (!bandOutOfBounds) {
    if (band.scrollVelPerFrame > 0.5 || (band.scrollVelPerFrame >= -0.5 && scrollDeltaY >= 0)) {
      bandOutOfBounds = botRunway < leadMargin || topRunway < 24;
    } else {
      bandOutOfBounds = topRunway < leadMargin || botRunway < 24;
    }
  }

  const needsCapture =
    backdropReady &&
    canCapture &&
    (timing.dirty ||
      bandOutOfBounds ||
      (!isScrollingBackdrop && trackingBackdrop && now - timing.lastPassiveCapture >= 16));

  if (backdropCtx && needsCapture) {
    const rootRect = activeScrollRoot?.getBoundingClientRect();
    const maxSafeTop = rootRect
      ? Math.max(0, Math.min(BAND_EXTRA_PAD, stripRect.top - rootRect.top))
      : BAND_EXTRA_PAD;

    let rawTopPad = BAND_EXTRA_PAD * 0.5;
    if (band.scrollVelPerFrame > 2) {
      rawTopPad = 140;
    } else if (band.scrollVelPerFrame < -2) {
      rawTopPad = 400;
    }
    const overscanTop = Math.min(rawTopPad, maxSafeTop);
    const bandHeight = canvasH + BAND_EXTRA_PAD;
    const bandTopViewport = stripRect.top - overscanTop;

    const proxyScale = getBackdropProxyScale();
    const pixelW = Math.max(2, Math.round(canvasW * proxyScale));
    const pixelH = Math.max(2, Math.round(bandHeight * proxyScale));
    const canShift =
      !timing.dirty &&
      bandMatches &&
      backdropCanvas.width === pixelW &&
      backdropCanvas.height === pixelH &&
      Boolean(scratchCanvas && scratchCtx);

    const rawShiftCss = canShift
      ? currentScrollTop - band.capturedScrollTop - (overscanTop - band.overscanTop)
      : 0;
    const shiftPx = canShift ? Math.round(rawShiftCss * proxyScale) : 0;
    const useIncremental =
      canShift &&
      Math.abs(shiftPx) > 0 &&
      Math.abs(shiftPx) < pixelH - Math.ceil(proxyScale * 4);

    let capturedScrollTop = currentScrollTop;
    let luma: number;

    if (useIncremental && scratchCanvas && scratchCtx) {
      if (scratchCanvas.width !== pixelW || scratchCanvas.height !== pixelH) {
        scratchCanvas.width = pixelW;
        scratchCanvas.height = pixelH;
      }
      scratchCtx.setTransform(1, 0, 0, 1, 0, 0);
      scratchCtx.clearRect(0, 0, pixelW, pixelH);
      scratchCtx.drawImage(backdropCanvas, 0, 0);

      backdropCtx.setTransform(1, 0, 0, 1, 0, 0);
      backdropCtx.clearRect(0, 0, pixelW, pixelH);

      const copyH = pixelH - Math.abs(shiftPx);
      if (shiftPx > 0) {
        backdropCtx.drawImage(scratchCanvas, 0, shiftPx, pixelW, copyH, 0, 0, pixelW, copyH);
      } else {
        backdropCtx.drawImage(scratchCanvas, 0, 0, pixelW, copyH, 0, -shiftPx, pixelW, copyH);
      }

      const alignedShiftCss = shiftPx / proxyScale;
      // Snap capturedScrollTop to the rounded pixel shift so incremental copies never drift.
      capturedScrollTop =
        band.capturedScrollTop + alignedShiftCss + (overscanTop - band.overscanTop);

      const dirtyPxTop = shiftPx > 0 ? copyH : 0;
      const dirtyPxBot = shiftPx > 0 ? pixelH : -shiftPx;
      const sample = paintBackdropStrip(
        backdropCanvas,
        backdropCtx,
        {
          left: stripRect.left,
          top: bandTopViewport,
          width: canvasW,
          height: bandHeight,
        },
        isDark,
        dockShell,
        {
          dirtyViewportTop: bandTopViewport + dirtyPxTop / proxyScale - 1,
          dirtyViewportBottom: bandTopViewport + dirtyPxBot / proxyScale + 1,
        }
      );
      luma = sample.luma;
    } else {
      const sample = paintBackdropStrip(
        backdropCanvas,
        backdropCtx,
        {
          left: stripRect.left,
          top: bandTopViewport,
          width: canvasW,
          height: bandHeight,
        },
        isDark,
        dockShell
      );
      luma = sample.luma;
    }

    timing.luma = luma;
    band.bandId += 1;
    band.scrollRoot = activeScrollRoot;
    band.capturedScrollTop = capturedScrollTop;
    band.overscanTop = overscanTop;
    band.bandHeight = bandHeight;
    band.stripW = canvasW;
    band.stripH = canvasH;
    band.isDark = isDark;
    band.valid = true;
    timing.dirty = false;
    timing.lastPassiveCapture = now;

    const liveDeltaAfter = currentScrollTop - capturedScrollTop;
    const nextOffsetY = (overscanTop + liveDeltaAfter) / Math.max(1, bandHeight);
    band.lastOffsetY = nextOffsetY;
    return {
      captured: true,
      valid: true,
      bandId: band.bandId,
      currentScrollTop,
      capturedScrollTop,
      overscanTop,
      bandHeight,
      luma,
      scaleY: canvasH / Math.max(1, bandHeight),
      offsetY: nextOffsetY,
      isScrollingBackdrop,
      trackingBackdrop,
    };
  }

  const liveScrollDelta = bandMatches ? currentScrollTop - band.capturedScrollTop : 0;
  // Hold the previous band's UV window when switching tabs/themes while capture is paused,
  // otherwise scaleY collapses to 1.0 and squashes the entire 638px overscan strip into the dock.
  const holdScaleY = band.valid ? band.stripH / Math.max(1, band.bandHeight) : 1.0;
  const holdOffsetY = band.valid ? band.lastOffsetY : 0.0;
  const nextOffsetY = bandMatches
    ? (band.overscanTop + liveScrollDelta) / Math.max(1, band.bandHeight)
    : holdOffsetY;
  if (bandMatches) {
    band.lastOffsetY = nextOffsetY;
  }

  return {
    captured: false,
    valid: bandMatches,
    bandId: band.bandId,
    currentScrollTop,
    capturedScrollTop: band.capturedScrollTop,
    overscanTop: band.overscanTop,
    bandHeight: band.bandHeight,
    luma: timing.luma,
    scaleY: bandMatches ? canvasH / Math.max(1, band.bandHeight) : holdScaleY,
    offsetY: nextOffsetY,
    isScrollingBackdrop,
    trackingBackdrop,
  };
}

export interface DockEnvironmentListenerParams {
  dockShell: HTMLElement;
  useIosOverlay: boolean;
  onScrollWake: (untilMs: number) => void;
  onMutationDirty: () => void;
  onVisibilityChange: (hidden: boolean) => void;
}

export function attachDockEnvironmentListeners(
  params: DockEnvironmentListenerParams
): () => void {
  const { dockShell, useIosOverlay, onScrollWake, onMutationDirty, onVisibilityChange } = params;

  const handleScroll = (e: Event) => {
    const target = e.target;
    if (
      target === document ||
      target === window ||
      (target instanceof HTMLElement && target.classList.contains('main-scroll-content'))
    ) {
      onScrollWake(performance.now() + SCROLL_WAKE_MS);
    }
  };

  const handlePageTouchMove = (e: TouchEvent) => {
    const target = e.target;
    if (target instanceof Node && dockShell.contains(target)) return;
    onScrollWake(performance.now() + SCROLL_WAKE_MS);
  };

  const handleVisibility = () => {
    onVisibilityChange(document.visibilityState === 'hidden');
  };

  let mutationObserver: MutationObserver | null = null;
  let mutationTimer: number | null = null;
  if (typeof MutationObserver !== 'undefined') {
    const observeTarget = document.getElementById('root') || document.body;
    const isIrrelevantMutationTarget = (node: Node): boolean => {
      const el = node instanceof Element ? node : node.parentElement;
      if (!el || !el.isConnected) return true;
      if (dockShell.contains(el)) return true;
      return Boolean(
        el.closest(
          '#dock-shell, [data-tab-panel-active="false"], [data-subpage="true"], .hidden, [role="dialog"], .liquid-toast-pill'
        )
      );
    };
    mutationObserver = new MutationObserver((mutations) => {
      const hasRelevantMutation = mutations.some((m) => !isIrrelevantMutationTarget(m.target));
      if (!hasRelevantMutation) return;
      if (mutationTimer !== null) {
        window.clearTimeout(mutationTimer);
      }
      mutationTimer = window.setTimeout(() => {
        mutationTimer = null;
        onMutationDirty();
      }, 16);
    });
    mutationObserver.observe(observeTarget, { childList: true, subtree: true });
  }

  const handleTouchStart = (e: TouchEvent) => {
    if (e.cancelable) {
      e.preventDefault();
    }
  };

  if (!useIosOverlay) {
    dockShell.addEventListener('touchstart', handleTouchStart, { passive: false });
  }
  document.addEventListener('scroll', handleScroll, { passive: true, capture: true });
  document.addEventListener('touchmove', handlePageTouchMove, { passive: true });
  document.addEventListener('visibilitychange', handleVisibility);

  return () => {
    if (mutationTimer !== null) {
      window.clearTimeout(mutationTimer);
    }
    mutationObserver?.disconnect();
    if (!useIosOverlay) {
      dockShell.removeEventListener('touchstart', handleTouchStart);
    }
    document.removeEventListener('scroll', handleScroll, true);
    document.removeEventListener('touchmove', handlePageTouchMove);
    document.removeEventListener('visibilitychange', handleVisibility);
  };
}
