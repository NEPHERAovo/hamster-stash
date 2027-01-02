import {
  findVisibleScrollRoot,
  getBackdropProxyScale,
  paintBackdropStrip,
} from './backdropProxy';

const BAND_EXTRA_PAD = 720;
const SCROLL_WAKE_MS = 380;
const MAX_SLICE_CSS_PER_FRAME = 200;
const TRANSITION_STRIP_INTERVAL_MS = 48;
const SWITCH_FADE_OUT_MS = 45;
const SWITCH_FADE_IN_MS = 140;
const MAX_AWAIT_NEW_ROOT_MS = 130;

function positiveMod(val: number, mod: number): number {
  if (mod <= 0) return 0;
  return ((val % mod) + mod) % mod;
}

export interface DockBackdropBandState {
  bandId: number;
  scrollRoot: HTMLElement | null;
  capturedScrollTop: number;
  lastScrollTop: number;
  lastScrollTime: number;
  scrollVelPerFrame: number;
  overscanTop: number;
  bandHeight: number;
  ringOriginDocY: number;
  docMinY: number;
  docMaxY: number;
  lastOffsetY: number;
  stripW: number;
  stripH: number;
  proxyScale: number;
  pixelH: number;
  isDark: boolean;
  valid: boolean;
  stripOnlyMode?: boolean;
}

export interface DockBackdropTimingState {
  dirty: boolean;
  trackUntil: number;
  scrollTrackUntil: number;
  pauseUntil: number;
  settleCaptureAt: number;
  lastPassiveCapture: number;
  luma: number;
  switchStartAt?: number;
  transitionUntil?: number;
  lastTransitionCapture?: number;
  transitionFadeStart?: number;
  awaitingNewRoot?: HTMLElement | null;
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
    ringOriginDocY: 0,
    docMinY: 0,
    docMaxY: 1,
    lastOffsetY: 0,
    stripW: 1,
    stripH: 1,
    proxyScale: 1.5,
    pixelH: 2,
    isDark: false,
    valid: false,
    stripOnlyMode: false,
  };
}

export interface BackdropSliceUpload {
  dstY: number;
  canvas: HTMLCanvasElement;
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
  sliceCanvas?: HTMLCanvasElement;
  sliceCtx?: CanvasRenderingContext2D | null;
  sliceWrapCanvas?: HTMLCanvasElement;
  sliceWrapCtx?: CanvasRenderingContext2D | null;
  band: DockBackdropBandState;
  timing: DockBackdropTimingState;
  canCapture: boolean;
  supportsRingUpload?: boolean;
}

export interface SampleDockBackdropResult {
  captured: boolean;
  fullUpload: boolean;
  sliceUploads: BackdropSliceUpload[];
  valid: boolean;
  bandId: number;
  currentScrollTop: number;
  capturedScrollTop: number;
  overscanTop: number;
  bandHeight: number;
  luma: number;
  backdropMix: number;
  scaleY: number;
  offsetY: number;
  isScrollingBackdrop: boolean;
  trackingBackdrop: boolean;
}

function computeBackdropMix(timing: DockBackdropTimingState, now: number): number {
  const switchStart = timing.switchStartAt ?? 0;
  if (switchStart <= 0) return 1.0;

  const fadeStart = timing.transitionFadeStart ?? 0;
  if (fadeStart > 0) {
    const progress = (now - fadeStart) / SWITCH_FADE_IN_MS;
    if (progress >= 1.0) {
      timing.switchStartAt = 0;
      timing.transitionFadeStart = 0;
      return 1.0;
    }
    const clamped = Math.max(0, Math.min(1, progress));
    return clamped * clamped * (3 - 2 * clamped);
  }

  const outProgress = (now - switchStart) / SWITCH_FADE_OUT_MS;
  return Math.max(0, 1.0 - Math.min(1, outProgress));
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
    sliceCanvas,
    sliceCtx,
    sliceWrapCanvas,
    sliceWrapCtx,
    band,
    timing,
    canCapture,
    supportsRingUpload = true,
  } = params;

  const canvasW = rect.width + padX * 2;
  const canvasH = rect.height + padY * 2;
  const isScrollingBackdrop = now < timing.scrollTrackUntil;
  const hasPendingSettle = timing.settleCaptureAt > 0;
  const settleDue = hasPendingSettle && now >= timing.settleCaptureAt;
  const inTransition = !isScrollingBackdrop && !settleDue && (timing.transitionUntil ?? 0) > now;
  const isFadingBackdrop = (timing.switchStartAt ?? 0) > 0;
  const trackingBackdrop =
    isScrollingBackdrop || inTransition || hasPendingSettle || isFadingBackdrop || now < timing.trackUntil;
  const backdropReady = isScrollingBackdrop || now >= timing.pauseUntil;

  const stripRect = {
    left: rect.left - padX,
    top: rect.top - padY,
    width: canvasW,
    height: canvasH,
  };
  const activeScrollRoot =
    !timing.dirty && !inTransition && band.scrollRoot && band.scrollRoot.isConnected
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

  const proxyScale = getBackdropProxyScale();
  const bandMatches =
    band.valid &&
    !band.stripOnlyMode &&
    band.scrollRoot === activeScrollRoot &&
    band.stripW === canvasW &&
    band.stripH === canvasH &&
    band.proxyScale === proxyScale &&
    band.isDark === isDark;

  const visTopDocY = currentScrollTop + stripRect.top;
  const visBotDocY = visTopDocY + canvasH;
  const topRunway = bandMatches ? visTopDocY - band.docMinY : -1;
  const botRunway = bandMatches ? band.docMaxY - visBotDocY : -1;
  const leadMargin = Math.max(88, Math.min(200, Math.abs(band.scrollVelPerFrame) * 3.2));

  let needExtendBottom = false;
  let needExtendTop = false;
  let bandOutOfBounds = !bandMatches;
  if (!bandOutOfBounds) {
    if (botRunway < leadMargin && band.scrollVelPerFrame >= -0.5) {
      needExtendBottom = true;
    } else if (topRunway < leadMargin && band.scrollVelPerFrame <= 0.5) {
      needExtendTop = true;
    } else if (botRunway < 24) {
      needExtendBottom = true;
    } else if (topRunway < 24) {
      needExtendTop = true;
    }
    bandOutOfBounds = needExtendBottom || needExtendTop;
  }

  // During a tab switch transition, wait until the new tab's scroll root is mounted (avoiding
  // stale old-tab or Suspense blank captures), then track the landing cards with cheap 98px strip
  // slices instead of freezing a mid-flight 818px snapshot and hard-snapping 420ms later.
  if (inTransition && backdropCtx && canCapture && backdropReady) {
    const awaitingRoot = timing.awaitingNewRoot ?? null;
    const waitExpired = now >= timing.pauseUntil + MAX_AWAIT_NEW_ROOT_MS;
    const stillOnOldRoot = Boolean(awaitingRoot && activeScrollRoot === awaitingRoot);
    const awaitingScrollPanel = Boolean(
      awaitingRoot &&
      awaitingRoot.classList.contains('main-scroll-content') &&
      (!activeScrollRoot || !activeScrollRoot.classList.contains('main-scroll-content'))
    );

    if (!waitExpired && (stillOnOldRoot || awaitingScrollPanel)) {
      const holdScaleY = band.valid ? band.stripH / Math.max(1, band.bandHeight) : 1.0;
      const holdOffsetY = band.valid ? band.lastOffsetY : 0.0;
      return {
        captured: false,
        fullUpload: false,
        sliceUploads: [],
        valid: false,
        bandId: band.bandId,
        currentScrollTop,
        capturedScrollTop: band.capturedScrollTop,
        overscanTop: band.overscanTop,
        bandHeight: band.bandHeight,
        luma: timing.luma,
        backdropMix: computeBackdropMix(timing, now),
        scaleY: holdScaleY,
        offsetY: holdOffsetY,
        isScrollingBackdrop,
        trackingBackdrop,
      };
    }

    timing.awaitingNewRoot = null;
    const lastTransCap = timing.lastTransitionCapture ?? 0;
    const sinceLastTrans = lastTransCap > 0 ? now - lastTransCap : Infinity;
    const shouldCaptureTransitionStrip =
      lastTransCap === 0 ||
      sinceLastTrans >= TRANSITION_STRIP_INTERVAL_MS ||
      (timing.dirty && sinceLastTrans >= 32);

    if (shouldCaptureTransitionStrip) {
      const bandHeightRaw = canvasH + BAND_EXTRA_PAD;
      const pixelW = Math.max(2, Math.round(canvasW * proxyScale));
      const pixelH = Math.max(2, Math.round(bandHeightRaw * proxyScale));
      const alignedBandHeight = pixelH / proxyScale;
      const stripPixelH = Math.max(2, Math.min(pixelH, Math.round(canvasH * proxyScale)));
      const alignedStripH = stripPixelH / proxyScale;
      const canUseStripSlice =
        supportsRingUpload &&
        Boolean(sliceCanvas && sliceCtx) &&
        backdropCanvas.width === pixelW &&
        backdropCanvas.height === pixelH &&
        band.valid;

      if (canUseStripSlice && sliceCanvas && sliceCtx) {
        if (sliceCanvas.width !== pixelW || sliceCanvas.height !== stripPixelH) {
          sliceCanvas.width = pixelW;
          sliceCanvas.height = stripPixelH;
        }
        const sample = paintBackdropStrip(
          sliceCanvas,
          sliceCtx,
          {
            left: stripRect.left,
            top: stripRect.top,
            width: canvasW,
            height: alignedStripH,
          },
          isDark,
          dockShell,
          { scrollRoot: activeScrollRoot }
        );
        timing.luma = sample.luma;
        timing.dirty = false;
        timing.lastTransitionCapture = now;
        if ((timing.switchStartAt ?? 0) > 0 && (timing.transitionFadeStart ?? 0) === 0) {
          timing.transitionFadeStart = now;
        }
        band.bandId += 1;
        band.scrollRoot = activeScrollRoot;
        band.capturedScrollTop = currentScrollTop;
        band.stripW = canvasW;
        band.stripH = alignedStripH;
        band.bandHeight = alignedBandHeight;
        band.proxyScale = proxyScale;
        band.pixelH = pixelH;
        band.isDark = isDark;
        band.valid = true;
        band.stripOnlyMode = true;
        band.lastOffsetY = 0;

        return {
          captured: true,
          fullUpload: false,
          sliceUploads: [{ dstY: 0, canvas: sliceCanvas }],
          valid: true,
          bandId: band.bandId,
          currentScrollTop,
          capturedScrollTop: currentScrollTop,
          overscanTop: 0,
          bandHeight: alignedBandHeight,
          luma: sample.luma,
          backdropMix: computeBackdropMix(timing, now),
          scaleY: alignedStripH / Math.max(1, alignedBandHeight),
          offsetY: 0,
          isScrollingBackdrop,
          trackingBackdrop,
        };
      }
    } else if (band.stripOnlyMode && band.valid) {
      return {
        captured: false,
        fullUpload: false,
        sliceUploads: [],
        valid: true,
        bandId: band.bandId,
        currentScrollTop,
        capturedScrollTop: band.capturedScrollTop,
        overscanTop: 0,
        bandHeight: band.bandHeight,
        luma: timing.luma,
        backdropMix: computeBackdropMix(timing, now),
        scaleY: band.stripH / Math.max(1, band.bandHeight),
        offsetY: 0,
        isScrollingBackdrop,
        trackingBackdrop,
      };
    }
  }

  const needsCapture =
    backdropReady &&
    canCapture &&
    (timing.dirty || bandOutOfBounds || settleDue);

  if (backdropCtx && needsCapture) {
    const bandHeightRaw = canvasH + BAND_EXTRA_PAD;
    const pixelW = Math.max(2, Math.round(canvasW * proxyScale));
    const pixelH = Math.max(2, Math.round(bandHeightRaw * proxyScale));
    const alignedBandHeight = pixelH / proxyScale;

    const canRingSlice =
      supportsRingUpload &&
      !timing.dirty &&
      !settleDue &&
      bandMatches &&
      backdropCanvas.width === pixelW &&
      backdropCanvas.height === pixelH &&
      Boolean(sliceCanvas && sliceCtx);

    const fastFlick = Math.abs(band.scrollVelPerFrame) > 22;

    if (canRingSlice && sliceCanvas && sliceCtx && (needExtendBottom || needExtendTop)) {
      const deficitCss = needExtendBottom
        ? Math.max(0, leadMargin + 168 - botRunway)
        : Math.max(0, leadMargin + 168 - topRunway);
      const visibleDeficitCss = needExtendBottom
        ? Math.max(0, 24 - botRunway)
        : Math.max(0, 24 - topRunway);

      if (deficitCss > 0 && deficitCss < alignedBandHeight - canvasH) {
        const clampedCss = Math.min(
          alignedBandHeight - canvasH - 4,
          Math.max(visibleDeficitCss, Math.min(deficitCss, MAX_SLICE_CSS_PER_FRAME))
        );
        const stepPx = Math.max(2, Math.min(pixelH - 2, Math.ceil(clampedCss * proxyScale)));
        const stepCss = stepPx / proxyScale;

        const sliceDocStart = needExtendBottom ? band.docMaxY : band.docMinY - stepCss;
        const rawDstRow = Math.round((sliceDocStart - band.ringOriginDocY) * proxyScale);
        const dstRow = positiveMod(rawDstRow, pixelH);
        const sliceUploads: BackdropSliceUpload[] = [];

        const paintRingSegment = (
          segCanvas: HTMLCanvasElement,
          segCtx: CanvasRenderingContext2D,
          segDstRow: number,
          segDocStart: number,
          segHeightPx: number
        ) => {
          const segHeightCss = segHeightPx / proxyScale;
          if (segCanvas.width !== pixelW || segCanvas.height !== segHeightPx) {
            segCanvas.width = pixelW;
            segCanvas.height = segHeightPx;
          }
          const sample = paintBackdropStrip(
            segCanvas,
            segCtx,
            {
              left: stripRect.left,
              top: segDocStart - currentScrollTop,
              width: canvasW,
              height: segHeightCss,
            },
            isDark,
            dockShell,
            { skipTextRange: fastFlick, scrollRoot: activeScrollRoot }
          );
          timing.luma = sample.luma;
          sliceUploads.push({ dstY: segDstRow, canvas: segCanvas });
        };

        if (dstRow + stepPx <= pixelH) {
          paintRingSegment(sliceCanvas, sliceCtx, dstRow, sliceDocStart, stepPx);
        } else if (sliceWrapCanvas && sliceWrapCtx) {
          const firstPx = pixelH - dstRow;
          const secondPx = stepPx - firstPx;
          paintRingSegment(sliceCanvas, sliceCtx, dstRow, sliceDocStart, firstPx);
          paintRingSegment(
            sliceWrapCanvas,
            sliceWrapCtx,
            0,
            sliceDocStart + firstPx / proxyScale,
            secondPx
          );
        } else {
          const firstPx = Math.max(2, pixelH - dstRow);
          const adjustedStepCss = firstPx / proxyScale;
          const adjDocStart = needExtendBottom ? band.docMaxY : band.docMinY - adjustedStepCss;
          paintRingSegment(sliceCanvas, sliceCtx, dstRow, adjDocStart, firstPx);
          if (needExtendBottom) {
            band.docMinY += adjustedStepCss;
            band.docMaxY += adjustedStepCss;
          } else {
            band.docMinY -= adjustedStepCss;
            band.docMaxY -= adjustedStepCss;
          }
          band.bandId += 1;
          band.capturedScrollTop = currentScrollTop;
          timing.lastPassiveCapture = now;
          const offsetY = positiveMod((visTopDocY - band.ringOriginDocY) / band.bandHeight, 1.0);
          band.lastOffsetY = offsetY;
          return {
            captured: true,
            fullUpload: false,
            sliceUploads,
            valid: true,
            bandId: band.bandId,
            currentScrollTop,
            capturedScrollTop: currentScrollTop,
            overscanTop: band.overscanTop,
            bandHeight: band.bandHeight,
            luma: timing.luma,
            backdropMix: computeBackdropMix(timing, now),
            scaleY: canvasH / Math.max(1, band.bandHeight),
            offsetY,
            isScrollingBackdrop,
            trackingBackdrop,
          };
        }

        if (needExtendBottom) {
          band.docMinY += stepCss;
          band.docMaxY += stepCss;
        } else {
          band.docMinY -= stepCss;
          band.docMaxY -= stepCss;
        }
        band.bandId += 1;
        band.capturedScrollTop = currentScrollTop;
        timing.lastPassiveCapture = now;
        const offsetY = positiveMod((visTopDocY - band.ringOriginDocY) / band.bandHeight, 1.0);
        band.lastOffsetY = offsetY;
        return {
          captured: true,
          fullUpload: false,
          sliceUploads,
          valid: true,
          bandId: band.bandId,
          currentScrollTop,
          capturedScrollTop: currentScrollTop,
          overscanTop: band.overscanTop,
          bandHeight: band.bandHeight,
          luma: timing.luma,
          backdropMix: computeBackdropMix(timing, now),
          scaleY: canvasH / Math.max(1, band.bandHeight),
          offsetY,
          isScrollingBackdrop,
          trackingBackdrop,
        };
      }
    }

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
    const bandTopViewport = stripRect.top - overscanTop;

    const sample = paintBackdropStrip(
      backdropCanvas,
      backdropCtx,
      {
        left: stripRect.left,
        top: bandTopViewport,
        width: canvasW,
        height: alignedBandHeight,
      },
      isDark,
      dockShell,
      { scrollRoot: activeScrollRoot }
    );

    const originDocY = currentScrollTop + bandTopViewport;
    timing.luma = sample.luma;
    band.bandId += 1;
    band.scrollRoot = activeScrollRoot;
    band.capturedScrollTop = currentScrollTop;
    band.overscanTop = overscanTop;
    band.bandHeight = alignedBandHeight;
    band.ringOriginDocY = originDocY;
    band.docMinY = originDocY;
    band.docMaxY = originDocY + alignedBandHeight;
    band.stripW = canvasW;
    band.stripH = canvasH;
    band.proxyScale = proxyScale;
    band.pixelH = pixelH;
    band.isDark = isDark;
    band.valid = true;
    band.stripOnlyMode = false;
    timing.dirty = false;
    timing.awaitingNewRoot = null;
    if ((timing.switchStartAt ?? 0) > 0 && (timing.transitionFadeStart ?? 0) === 0) {
      timing.transitionFadeStart = now;
    }
    if (settleDue) {
      timing.settleCaptureAt = 0;
      timing.transitionUntil = 0;
    }
    timing.lastPassiveCapture = now;

    const offsetY = positiveMod((visTopDocY - band.ringOriginDocY) / Math.max(1, alignedBandHeight), 1.0);
    band.lastOffsetY = offsetY;
    return {
      captured: true,
      fullUpload: true,
      sliceUploads: [],
      valid: true,
      bandId: band.bandId,
      currentScrollTop,
      capturedScrollTop: currentScrollTop,
      overscanTop,
      bandHeight: alignedBandHeight,
      luma: sample.luma,
      backdropMix: computeBackdropMix(timing, now),
      scaleY: canvasH / Math.max(1, alignedBandHeight),
      offsetY,
      isScrollingBackdrop,
      trackingBackdrop,
    };
  }

  const holdScaleY = band.valid ? band.stripH / Math.max(1, band.bandHeight) : 1.0;
  const holdOffsetY = band.valid ? band.lastOffsetY : 0.0;
  const nextOffsetY = bandMatches
    ? positiveMod((visTopDocY - band.ringOriginDocY) / Math.max(1, band.bandHeight), 1.0)
    : holdOffsetY;
  if (bandMatches) {
    band.lastOffsetY = nextOffsetY;
  }

  return {
    captured: false,
    fullUpload: false,
    sliceUploads: [],
    valid: bandMatches,
    bandId: band.bandId,
    currentScrollTop,
    capturedScrollTop: band.capturedScrollTop,
    overscanTop: band.overscanTop,
    bandHeight: band.bandHeight,
    luma: timing.luma,
    backdropMix: computeBackdropMix(timing, now),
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
      if (el.tagName === 'CANVAS' || el.classList.contains('liquid-glass-refresh-booster')) {
        return true;
      }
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
      }, 48);
    });
    mutationObserver.observe(observeTarget, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'fill', 'stroke', 'data-selected', 'aria-pressed'],
      characterData: true,
    });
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
