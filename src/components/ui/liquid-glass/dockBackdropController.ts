import { findVisibleScrollRoot, paintBackdropStrip } from './backdropProxy';

export interface DockBackdropBandState {
  scrollRoot: HTMLElement | null;
  capturedScrollTop: number;
  overscanTop: number;
  bandHeight: number;
  stripH: number;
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
    scrollRoot: null,
    capturedScrollTop: 0,
    overscanTop: 0,
    bandHeight: 1,
    stripH: 1,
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
  band: DockBackdropBandState;
  timing: DockBackdropTimingState;
  canCapture: boolean;
}

export interface SampleDockBackdropResult {
  captured: boolean;
  valid: boolean;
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
  const scrollDeltaY =
    band.valid && band.scrollRoot === activeScrollRoot
      ? currentScrollTop - band.capturedScrollTop
      : 0;
  const bandTopEdge = band.overscanTop + scrollDeltaY;
  const bandOutOfBounds =
    !band.valid ||
    band.scrollRoot !== activeScrollRoot ||
    band.stripH !== canvasH ||
    bandTopEdge < 20 ||
    bandTopEdge + canvasH > band.bandHeight - 20;

  // Tall-band GPU UV scroll cache: most scroll frames shift UVs on GPU with zero DOM/2D repaint;
  // only recapture the overscan band when scroll nears the band edge or DOM mutates.
  const needsCapture =
    backdropReady &&
    canCapture &&
    (timing.dirty ||
      bandOutOfBounds ||
      (!isScrollingBackdrop && trackingBackdrop && now - timing.lastPassiveCapture >= 64));

  if (backdropCtx && needsCapture) {
    const rootRect = activeScrollRoot?.getBoundingClientRect();
    const maxSafeTop = rootRect ? Math.max(0, stripRect.top - rootRect.top) : 160;
    let rawTopPad = 150;
    let rawBotPad = 160;
    if (scrollDeltaY > 8) {
      rawTopPad = 96;
      rawBotPad = 240;
    } else if (scrollDeltaY < -8) {
      rawTopPad = 220;
      rawBotPad = 96;
    }
    const overscanTop = Math.min(rawTopPad, maxSafeTop);
    const overscanBot = rawBotPad;
    const bandHeight = canvasH + overscanTop + overscanBot;

    const sample = paintBackdropStrip(
      backdropCanvas,
      backdropCtx,
      {
        left: stripRect.left,
        top: stripRect.top - overscanTop,
        width: canvasW,
        height: bandHeight,
      },
      isDark,
      dockShell
    );
    timing.luma = sample.luma;
    band.scrollRoot = activeScrollRoot;
    band.capturedScrollTop = currentScrollTop;
    band.overscanTop = overscanTop;
    band.bandHeight = bandHeight;
    band.stripH = canvasH;
    band.valid = true;
    timing.dirty = false;
    timing.lastPassiveCapture = now;

    return {
      captured: true,
      valid: true,
      luma: sample.luma,
      scaleY: canvasH / Math.max(1, bandHeight),
      offsetY: overscanTop / Math.max(1, bandHeight),
      isScrollingBackdrop,
      trackingBackdrop,
    };
  }

  const liveScrollDelta =
    band.valid && band.scrollRoot === activeScrollRoot
      ? currentScrollTop - band.capturedScrollTop
      : 0;

  return {
    captured: false,
    valid: band.valid,
    luma: timing.luma,
    scaleY: band.valid ? canvasH / Math.max(1, band.bandHeight) : 1.0,
    offsetY: band.valid
      ? (band.overscanTop + liveScrollDelta) / Math.max(1, band.bandHeight)
      : 0.0,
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
      onScrollWake(performance.now() + 360);
    }
  };

  // Wake 90/120Hz GPU UV scroll tracking immediately on page touch drag (no forced DOM repaint).
  const handlePageTouchMove = (e: TouchEvent) => {
    const target = e.target;
    if (target instanceof Node && dockShell.contains(target)) return;
    onScrollWake(performance.now() + 360);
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
          '#dock-shell, [data-tab-panel-active="false"], .hidden, [role="dialog"], .liquid-toast-pill'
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
      }, 150);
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
