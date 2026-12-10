import React, { startTransition, useEffect, useRef, useState } from 'react';
import { useThemeStore } from '../../../stores/useThemeStore';
import { LiquidGlassRenderer } from './LiquidGlassRenderer';
import {
  paintLayerCanvas,
  uploadLayerTexture,
  extractSvgPathData,
  type DockTabItem,
  isTabActive,
  resolveTabLabel,
  resolveTabType,
} from './drawDockTexture';
import { findVisibleScrollRoot, paintBackdropStrip } from './backdropProxy';
import type { DockWorkerInMessage, DockWorkerOutMessage } from './liquidGlassDock.worker';
import { useLiquidSpring } from './useLiquidSpring';
import { getCategoryIcon } from '../../../utils/categoryIcons';
import { VelocityTracker, rubberBand } from '../../../utils/gesturePhysics';
import { shouldUseIosSwitchOverlay, triggerHaptic } from '../../../utils/haptics';
import { IosHapticSwitchOverlay } from '../IosHapticSwitchOverlay';
import { cn } from '../../../utils/cn';

export interface LiquidGlassDockProps {
  tabs: DockTabItem[];
  activeTab: string;
  onTabChange: (tabId: string) => void;
  className?: string;
}

const SIDE_PAD = 6;
const PAD_X = 18;
const PAD_Y = 20;
const transferredCanvases = new WeakSet<HTMLCanvasElement>();

const FALLBACK_ICON_MAP: Record<string, string> = {
  ledger: 'book-open',
  stats: 'trending-up',
  items: 'package',
  assets: 'wallet',
  saving: 'water',
  generic: 'squares-four',
};

export const LiquidGlassDock: React.FC<LiquidGlassDockProps> = ({
  tabs,
  activeTab,
  onTabChange,
  className,
}) => {
  const isDark = useThemeStore((s) => s.isDark);
  const useIosOverlay = shouldUseIosSwitchOverlay();
  const dockShellRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boosterRef = useRef<HTMLDivElement>(null);
  const inactiveSvgRef = useRef<HTMLDivElement>(null);
  const activeSvgRef = useRef<HTMLDivElement>(null);
  const [isGlFallback, setIsGlFallback] = useState(false);
  const [glEpoch, setGlEpoch] = useState(0);
  const [canvasEpoch, setCanvasEpoch] = useState(0);

  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;

  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;

  const onTabChangeRef = useRef(onTabChange);
  onTabChangeRef.current = onTabChange;

  const isDarkRef = useRef(isDark);
  isDarkRef.current = isDark;

  const isPointerDownRef = useRef(false);
  const pointerDownXRef = useRef(0);
  const isDraggingRef = useRef(false);
  const pressTargetRef = useRef(0);
  const texturesDirtyRef = useRef(true);
  const backdropDirtyRef = useRef(true);
  const backdropTrackUntilRef = useRef(0);
  const scrollTrackUntilRef = useRef(0);
  const backdropPauseUntilRef = useRef(0);
  const lastPassiveBackdropRef = useRef(0);
  const backdropLumaRef = useRef(isDark ? 0.1 : 0.92);
  const cachedDockRectRef = useRef({ left: 0, top: 0, width: 0, height: 0 });
  const backdropBandRef = useRef<{
    scrollRoot: HTMLElement | null;
    capturedScrollTop: number;
    overscanTop: number;
    bandHeight: number;
    stripH: number;
    valid: boolean;
  }>({
    scrollRoot: null,
    capturedScrollTop: 0,
    overscanTop: 0,
    bandHeight: 1,
    stripH: 1,
    valid: false,
  });
  const scheduleRenderRef = useRef<(() => void) | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const workerDisabledRef = useRef(false);
  const isRestoringContextRef = useRef(false);
  const velocityTrackerRef = useRef(new VelocityTracker(85));

  const visualActiveTabRef = useRef(activeTab);
  useEffect(() => {
    if (!isPointerDownRef.current) {
      visualActiveTabRef.current = activeTab;
      // Pause DOM-walking backdrop sampling during the initial launch/glide so iOS Safari
      // never stalls on getComputedStyle() while the new tab mounts.
      const now = performance.now();
      backdropPauseUntilRef.current = now + 180;
      backdropDirtyRef.current = true;
      backdropTrackUntilRef.current = now + 460;
      scheduleRenderRef.current?.();
    }
  }, [activeTab]);

  const { step, setDragPosition, resetTarget } = useLiquidSpring();
  const stepRef = useRef(step);
  stepRef.current = step;
  const resetTargetRef = useRef(resetTarget);
  resetTargetRef.current = resetTarget;
  const lastTabCountRef = useRef(tabs.length);

  useEffect(() => {
    texturesDirtyRef.current = true;
    backdropDirtyRef.current = true;
    backdropTrackUntilRef.current = performance.now() + 260;
    scheduleRenderRef.current?.();
  }, [tabs, isDark]);

  useEffect(() => {
    const dockShell = dockShellRef.current;
    if (!dockShell || typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0 && entry.contentRect.height > 0) {
          const r = dockShell.getBoundingClientRect();
          cachedDockRectRef.current = { left: r.left, top: r.top, width: r.width, height: r.height };
          texturesDirtyRef.current = true;
          backdropDirtyRef.current = true;
          scheduleRenderRef.current?.();
        }
      }
    });

    observer.observe(dockShell);
    return () => {
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    isRestoringContextRef.current = false;
    const canvas = canvasRef.current;
    const dockShell = dockShellRef.current;
    if (!canvas || !dockShell) return;

    const canUseWorker =
      !workerDisabledRef.current &&
      typeof Worker !== 'undefined' &&
      typeof OffscreenCanvas !== 'undefined' &&
      typeof createImageBitmap === 'function' &&
      typeof canvas.transferControlToOffscreen === 'function';

    if (canUseWorker) {
      if (transferredCanvases.has(canvas)) {
        setCanvasEpoch((prev) => prev + 1);
        return;
      }

      let offscreen: OffscreenCanvas;
      let worker: Worker;
      try {
        offscreen = canvas.transferControlToOffscreen();
        transferredCanvases.add(canvas);
        worker = new Worker(new URL('./liquidGlassDock.worker.ts', import.meta.url), {
          type: 'module',
        });
      } catch {
        workerDisabledRef.current = true;
        setCanvasEpoch((prev) => prev + 1);
        return;
      }

      workerRef.current = worker;
      let isDestroyed = false;
      let pumpRafId: number | null = null;
      let lastCanvasW = 0;
      let lastCanvasH = 0;
      let textureUploadPending = false;
      let backdropUploadPending = false;
      let workerReady = false;

      const inactiveCanvas = document.createElement('canvas');
      const inactiveCtx = inactiveCanvas.getContext('2d');
      const activeCanvas = document.createElement('canvas');
      const activeCtx = activeCanvas.getContext('2d');
      const backdropCanvas = document.createElement('canvas');
      const backdropCtx = backdropCanvas.getContext('2d');

      const postToWorker = (msg: DockWorkerInMessage, transfer?: Transferable[]) => {
        if (isDestroyed) return;
        if (transfer && transfer.length > 0) {
          worker.postMessage(msg, transfer);
        } else {
          worker.postMessage(msg);
        }
      };

      const resolveActiveIndex = () => {
        const currentTabs = tabsRef.current;
        return Math.max(
          0,
          currentTabs.findIndex((t) => isTabActive(t, visualActiveTabRef.current))
        );
      };

      const syncWorkerConfig = () => {
        if (!workerReady || isDestroyed) return;
        let rect = cachedDockRectRef.current;
        if (rect.width <= 0 || rect.height <= 0) {
          const measured = dockShell.getBoundingClientRect();
          rect = { left: measured.left, top: measured.top, width: measured.width, height: measured.height };
          cachedDockRectRef.current = rect;
        }
        if (rect.width <= 0 || rect.height <= 0) return;

        const dpr = Math.max(1.5, Math.min(window.devicePixelRatio || 1, 3));
        postToWorker({
          type: 'config',
          dockW: rect.width,
          dockH: rect.height,
          dpr,
          isDark: isDarkRef.current,
          tabCount: tabsRef.current.length,
          activeIdx: resolveActiveIndex(),
          isPointerDown: isPointerDownRef.current,
          isDragging: isDraggingRef.current,
          pressTarget: pressTargetRef.current,
        });
      };

      const syncWorkerTextures = () => {
        if (!workerReady || isDestroyed || textureUploadPending || !inactiveCtx || !activeCtx) return;
        const rect = cachedDockRectRef.current;
        if (rect.width <= 0 || rect.height <= 0) return;

        const dockW = rect.width;
        const dockH = rect.height;
        const canvasW = dockW + PAD_X * 2;
        const canvasH = dockH + PAD_Y * 2;
        if (!texturesDirtyRef.current && canvasW === lastCanvasW && canvasH === lastCanvasH) return;

        const dpr = Math.max(1.5, Math.min(window.devicePixelRatio || 1, 3));
        const currentTabs = tabsRef.current;
        const currentIsDark = isDarkRef.current;
        const inactiveColor = currentIsDark ? '#E8ECF8' : '#1A1E29';
        const activeColor = currentIsDark ? '#589BFF' : '#007AFF';
        const inactivePaths = extractSvgPathData(inactiveSvgRef.current);
        const activePaths = extractSvgPathData(activeSvgRef.current);

        paintLayerCanvas(
          inactiveCanvas,
          inactiveCtx,
          currentTabs,
          canvasW,
          canvasH,
          PAD_X,
          PAD_Y,
          dockW,
          dpr,
          inactiveColor,
          inactivePaths
        );
        paintLayerCanvas(
          activeCanvas,
          activeCtx,
          currentTabs,
          canvasW,
          canvasH,
          PAD_X,
          PAD_Y,
          dockW,
          dpr,
          activeColor,
          activePaths
        );

        lastCanvasW = canvasW;
        lastCanvasH = canvasH;
        texturesDirtyRef.current = false;
        textureUploadPending = true;

        void Promise.all([createImageBitmap(inactiveCanvas), createImageBitmap(activeCanvas)])
          .then(([inactiveBmp, activeBmp]) => {
            textureUploadPending = false;
            if (isDestroyed) {
              inactiveBmp.close();
              activeBmp.close();
              return;
            }
            postToWorker(
              { type: 'textures', inactive: inactiveBmp, active: activeBmp },
              [inactiveBmp, activeBmp]
            );
            if (texturesDirtyRef.current) {
              syncWorkerTextures();
            }
          })
          .catch(() => {
            textureUploadPending = false;
          });
      };

      const pumpBackdrop = (now: number) => {
        pumpRafId = null;
        if (isDestroyed || !workerReady) return;
        const rect = cachedDockRectRef.current;
        if (rect.width <= 0 || rect.height <= 0) return;

        const canvasW = rect.width + PAD_X * 2;
        const canvasH = rect.height + PAD_Y * 2;
        const isScrollingBackdrop = now < scrollTrackUntilRef.current;
        const trackingBackdrop = isScrollingBackdrop || now < backdropTrackUntilRef.current;
        const backdropReady = isScrollingBackdrop || now >= backdropPauseUntilRef.current;

        const stripRect = {
          left: rect.left - PAD_X,
          top: rect.top - PAD_Y,
          width: canvasW,
          height: canvasH,
        };
        const band = backdropBandRef.current;
        const activeScrollRoot =
          !backdropDirtyRef.current && band.scrollRoot && band.scrollRoot.isConnected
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

        const needsCapture =
          backdropReady &&
          !backdropUploadPending &&
          (backdropDirtyRef.current ||
            bandOutOfBounds ||
            (!isScrollingBackdrop && trackingBackdrop && now - lastPassiveBackdropRef.current >= 64));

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
            isDarkRef.current,
            dockShell
          );
          backdropLumaRef.current = sample.luma;
          band.scrollRoot = activeScrollRoot;
          band.capturedScrollTop = currentScrollTop;
          band.overscanTop = overscanTop;
          band.bandHeight = bandHeight;
          band.stripH = canvasH;
          band.valid = true;
          backdropDirtyRef.current = false;
          lastPassiveBackdropRef.current = now;
          backdropUploadPending = true;

          const scaleY = canvasH / Math.max(1, bandHeight);
          const offsetY = overscanTop / Math.max(1, bandHeight);
          void createImageBitmap(backdropCanvas)
            .then((bitmap) => {
              backdropUploadPending = false;
              if (isDestroyed) {
                bitmap.close();
                return;
              }
              postToWorker(
                { type: 'backdrop', bitmap, luma: sample.luma, scaleY, offsetY },
                [bitmap]
              );
            })
            .catch(() => {
              backdropUploadPending = false;
            });
        } else if (band.valid) {
          const scaleY = canvasH / Math.max(1, band.bandHeight);
          const offsetY = (band.overscanTop + scrollDeltaY) / Math.max(1, band.bandHeight);
          postToWorker({
            type: 'scrollUv',
            scaleY,
            offsetY,
            scrolling: isScrollingBackdrop,
          });
        }

        if (!isDestroyed && (trackingBackdrop || backdropDirtyRef.current)) {
          pumpRafId = requestAnimationFrame(pumpBackdrop);
        }
      };

      const scheduleWorkerSync = () => {
        if (isDestroyed) return;
        syncWorkerConfig();
        syncWorkerTextures();
        if (pumpRafId === null && workerReady) {
          pumpRafId = requestAnimationFrame(pumpBackdrop);
        }
      };

      scheduleRenderRef.current = scheduleWorkerSync;

      worker.onmessage = (e: MessageEvent<DockWorkerOutMessage>) => {
        if (isDestroyed) return;
        const msg = e.data;
        if (msg.type === 'ready') {
          workerReady = true;
          setIsGlFallback(false);
          scheduleWorkerSync();
        } else if (msg.type === 'init-failed') {
          workerDisabledRef.current = true;
          setCanvasEpoch((prev) => prev + 1);
        } else if (msg.type === 'context-lost') {
          setIsGlFallback(true);
        } else if (msg.type === 'context-restored') {
          setIsGlFallback(false);
          setCanvasEpoch((prev) => prev + 1);
        } else if (msg.type === 'boost' && boosterRef.current) {
          boosterRef.current.dataset.active = msg.active ? 'true' : 'false';
        }
      };

      worker.onerror = () => {
        if (isDestroyed) return;
        workerDisabledRef.current = true;
        setCanvasEpoch((prev) => prev + 1);
      };

      postToWorker({ type: 'init', canvas: offscreen }, [offscreen]);

      const handleScroll = (e: Event) => {
        const target = e.target;
        if (
          target === document ||
          target === window ||
          (target instanceof HTMLElement && target.classList.contains('main-scroll-content'))
        ) {
          scrollTrackUntilRef.current = performance.now() + 360;
          if (pumpRafId === null && workerReady) {
            pumpRafId = requestAnimationFrame(pumpBackdrop);
          }
        }
      };

      const handlePageTouchMove = (e: TouchEvent) => {
        const target = e.target;
        if (target instanceof Node && dockShell.contains(target)) return;
        scrollTrackUntilRef.current = performance.now() + 360;
        if (pumpRafId === null && workerReady) {
          pumpRafId = requestAnimationFrame(pumpBackdrop);
        }
      };

      const handleVisibilityChange = () => {
        const hidden = document.visibilityState === 'hidden';
        postToWorker({ type: 'visibility', hidden });
        if (!hidden) {
          texturesDirtyRef.current = true;
          backdropDirtyRef.current = true;
          scheduleWorkerSync();
        } else if (pumpRafId !== null) {
          cancelAnimationFrame(pumpRafId);
          pumpRafId = null;
        }
      };

      let mutationObserver: MutationObserver | null = null;
      let mutationTimer: number | null = null;
      if (typeof MutationObserver !== 'undefined') {
        const observeTarget = document.getElementById('root') || document.body;
        mutationObserver = new MutationObserver(() => {
          if (mutationTimer !== null) {
            window.clearTimeout(mutationTimer);
          }
          mutationTimer = window.setTimeout(() => {
            mutationTimer = null;
            backdropDirtyRef.current = true;
            if (pumpRafId === null && workerReady) {
              pumpRafId = requestAnimationFrame(pumpBackdrop);
            }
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
      document.addEventListener('visibilitychange', handleVisibilityChange);

      return () => {
        isDestroyed = true;
        workerRef.current = null;
        scheduleRenderRef.current = null;
        if (mutationTimer !== null) {
          window.clearTimeout(mutationTimer);
        }
        mutationObserver?.disconnect();
        if (!useIosOverlay) {
          dockShell.removeEventListener('touchstart', handleTouchStart);
        }
        document.removeEventListener('scroll', handleScroll, true);
        document.removeEventListener('touchmove', handlePageTouchMove);
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        if (pumpRafId !== null) {
          cancelAnimationFrame(pumpRafId);
        }
        worker.postMessage({ type: 'dispose' } satisfies DockWorkerInMessage);
        worker.terminate();
      };
    }

    let isDestroyed = false;
    let animationFrameId: number | null = null;

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      isDestroyed = true;
      if (animationFrameId !== null) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
      }
      setIsGlFallback(true);
    };

    const handleContextRestored = () => {
      isRestoringContextRef.current = true;
      setIsGlFallback(false);
      setGlEpoch((prev) => prev + 1);
    };

    canvas.addEventListener('webglcontextlost', handleContextLost);
    canvas.addEventListener('webglcontextrestored', handleContextRestored);

    const renderer = LiquidGlassRenderer.create(canvas);
    if (!renderer) {
      setIsGlFallback(true);
      return () => {
        canvas.removeEventListener('webglcontextlost', handleContextLost);
        canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      };
    }

    setIsGlFallback(false);

    const offCanvas = document.createElement('canvas');
    const offCtx = offCanvas.getContext('2d');
    const backdropCanvas = document.createElement('canvas');
    const backdropCtx = backdropCanvas.getContext('2d');

    let lastTime = 0;
    let lastCanvasW = 0;
    let lastCanvasH = 0;

    const scheduleRender = () => {
      if (isDestroyed || animationFrameId !== null) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      lastTime = 0;
      animationFrameId = requestAnimationFrame(render);
    };

    scheduleRenderRef.current = scheduleRender;

    const render = (now: number) => {
      animationFrameId = null;
      if (isDestroyed || !canvas || !dockShell || renderer.gl.isContextLost()) return;

      const dt = lastTime === 0 ? 1 / 120 : Math.min(0.033, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      let rect = cachedDockRectRef.current;
      if (rect.width <= 0 || rect.height <= 0) {
        const measured = dockShell.getBoundingClientRect();
        rect = { left: measured.left, top: measured.top, width: measured.width, height: measured.height };
        cachedDockRectRef.current = rect;
      }
      if (rect.width <= 0 || rect.height <= 0) {
        return;
      }

      const dockW = rect.width;
      const dockH = rect.height;
      const canvasW = dockW + PAD_X * 2;
      const canvasH = dockH + PAD_Y * 2;
      const dpr = Math.max(1.5, Math.min(window.devicePixelRatio || 1, 3));

      const targetPixelW = Math.round(canvasW * dpr);
      const targetPixelH = Math.round(canvasH * dpr);

      if (renderer.resize(targetPixelW, targetPixelH)) {
        texturesDirtyRef.current = true;
        backdropDirtyRef.current = true;
      }

      const currentTabs = tabsRef.current;
      const currentIsDark = isDarkRef.current;

      if (
        offCtx &&
        (texturesDirtyRef.current || canvasW !== lastCanvasW || canvasH !== lastCanvasH)
      ) {
        const inactiveColor = currentIsDark ? '#E8ECF8' : '#1A1E29';
        const activeColor = currentIsDark ? '#589BFF' : '#007AFF';
        const inactivePaths = extractSvgPathData(inactiveSvgRef.current);
        const activePaths = extractSvgPathData(activeSvgRef.current);

        renderer.gl.activeTexture(renderer.gl.TEXTURE0);
        uploadLayerTexture(
          renderer.gl,
          renderer.inactiveTex,
          offCanvas,
          offCtx,
          currentTabs,
          canvasW,
          canvasH,
          PAD_X,
          PAD_Y,
          dockW,
          dpr,
          inactiveColor,
          inactivePaths
        );

        renderer.gl.activeTexture(renderer.gl.TEXTURE1);
        uploadLayerTexture(
          renderer.gl,
          renderer.activeTex,
          offCanvas,
          offCtx,
          currentTabs,
          canvasW,
          canvasH,
          PAD_X,
          PAD_Y,
          dockW,
          dpr,
          activeColor,
          activePaths
        );

        lastCanvasW = canvasW;
        lastCanvasH = canvasH;
        texturesDirtyRef.current = false;
      }

      const isScrollingBackdrop = now < scrollTrackUntilRef.current;
      const trackingBackdrop = isScrollingBackdrop || now < backdropTrackUntilRef.current;
      const backdropReady = isScrollingBackdrop || now >= backdropPauseUntilRef.current;

      const stripRect = {
        left: rect.left - PAD_X,
        top: rect.top - PAD_Y,
        width: canvasW,
        height: canvasH,
      };
      const band = backdropBandRef.current;
      const activeScrollRoot =
        !backdropDirtyRef.current && band.scrollRoot && band.scrollRoot.isConnected
          ? band.scrollRoot
          : findVisibleScrollRoot(stripRect, dockShell);
      const currentScrollTop = activeScrollRoot ? activeScrollRoot.scrollTop : 0;
      const scrollDeltaY = band.valid && band.scrollRoot === activeScrollRoot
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
        (backdropDirtyRef.current ||
          bandOutOfBounds ||
          (!isScrollingBackdrop && trackingBackdrop && now - lastPassiveBackdropRef.current >= 64));

      if (backdropCtx && needsCapture) {
        const rootRect = activeScrollRoot?.getBoundingClientRect();
        const maxSafeTop = rootRect ? Math.max(0, stripRect.top - rootRect.top) : 160;
        // Bias overscan ahead of active scroll velocity for longer zero-cost GPU UV scroll runs.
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
          currentIsDark,
          dockShell
        );
        backdropLumaRef.current = sample.luma;
        renderer.uploadBackdropCanvas(backdropCanvas);
        band.scrollRoot = activeScrollRoot;
        band.capturedScrollTop = currentScrollTop;
        band.overscanTop = overscanTop;
        band.bandHeight = bandHeight;
        band.stripH = canvasH;
        band.valid = true;
        backdropDirtyRef.current = false;
        lastPassiveBackdropRef.current = now;
      }

      const liveScrollDelta =
        band.valid && band.scrollRoot === activeScrollRoot
          ? currentScrollTop - band.capturedScrollTop
          : 0;
      const backdropUvScaleY = band.valid ? canvasH / Math.max(1, band.bandHeight) : 1.0;
      const backdropUvOffsetY = band.valid
        ? (band.overscanTop + liveScrollDelta) / Math.max(1, band.bandHeight)
        : 0.0;

      const activeIdx = Math.max(
        0,
        currentTabs.findIndex((t) => isTabActive(t, visualActiveTabRef.current))
      );
      const usableW = dockW - SIDE_PAD * 2;
      const colW = usableW / Math.max(1, currentTabs.length);
      const targetX = SIDE_PAD + colW * (activeIdx + 0.5);

      if (lastTabCountRef.current !== currentTabs.length) {
        lastTabCountRef.current = currentTabs.length;
        resetTargetRef.current(targetX);
      }

      const spring = stepRef.current(
        dt,
        targetX,
        isDraggingRef.current,
        pressTargetRef.current,
        colW,
        dockH
      );

      const dockR = Math.min(dockH * 0.5, 29);
      renderer.draw({
        canvasW,
        canvasH,
        dpr,
        isDark: currentIsDark,
        dockCx: PAD_X + dockW * 0.5 + spring.dockOffsetX,
        dockCy: PAD_Y + dockH * 0.5,
        dockHalfW: dockW * 0.5 * spring.dockScale,
        dockHalfH: dockH * 0.5,
        dockRadius: dockR,
        dropCx: PAD_X + spring.dropletX + spring.dockOffsetX,
        dropCy: PAD_Y + dockH * 0.5,
        dropHalfW: spring.dropHalfW,
        dropHalfH: spring.dropHalfH,
        dropRadius: spring.dropR,
        trigger: spring.smoothTrigger,
        dockGlow: spring.dockGlow,
        dockExpand: spring.dockExpand,
        deform: spring.deform,
        flowSkew: spring.flowSkew,
        velocityX: spring.dropletVelX,
        backdropLuma: backdropLumaRef.current,
        dockShiftX: spring.dockOffsetX,
        backdropUvScaleY,
        backdropUvOffsetY,
        refraction: 1.48,
        dispersion: 1.25,
        rimStrength: 0.92,
      });

      const isAnimating =
        isPointerDownRef.current ||
        isDraggingRef.current ||
        pressTargetRef.current > 0 ||
        trackingBackdrop ||
        backdropDirtyRef.current ||
        Math.abs(spring.dropletX - targetX) >= 0.08 ||
        Math.abs(spring.dropletVelX) >= 0.5 ||
        Math.abs(spring.dockOffsetX) >= 0.04 ||
        spring.pressAmount >= 0.002 ||
        spring.smoothTrigger >= 0.002 ||
        spring.dockGlow >= 0.002 ||
        Math.abs(spring.dockExpand) >= 0.002 ||
        Math.abs(spring.deform) >= 0.002 ||
        Math.abs(spring.flowSkew) >= 0.002;

      if (boosterRef.current) {
        const boost =
          isPointerDownRef.current ||
          isDraggingRef.current ||
          isScrollingBackdrop ||
          Math.abs(spring.dropletVelX) >= 0.5 ||
          spring.smoothTrigger >= 0.002;
        boosterRef.current.dataset.active = boost ? 'true' : 'false';
      }

      if (!isDestroyed && isAnimating) {
        animationFrameId = requestAnimationFrame(render);
      }
    };

    const handleScroll = (e: Event) => {
      const target = e.target;
      if (
        target === document ||
        target === window ||
        (target instanceof HTMLElement && target.classList.contains('main-scroll-content'))
      ) {
        scrollTrackUntilRef.current = performance.now() + 360;
        scheduleRender();
      }
    };

    // Wake 90/120Hz GPU UV scroll tracking immediately on page touch drag (no forced DOM repaint).
    const handlePageTouchMove = (e: TouchEvent) => {
      const target = e.target;
      if (target instanceof Node && dockShell.contains(target)) return;
      scrollTrackUntilRef.current = performance.now() + 360;
      scheduleRender();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        texturesDirtyRef.current = true;
        backdropDirtyRef.current = true;
        scheduleRender();
      } else if (animationFrameId !== null) {
        cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
      }
    };

    let mutationObserver: MutationObserver | null = null;
    let mutationTimer: number | null = null;
    if (typeof MutationObserver !== 'undefined') {
      const observeTarget = document.getElementById('root') || document.body;
      mutationObserver = new MutationObserver(() => {
        if (mutationTimer !== null) {
          window.clearTimeout(mutationTimer);
        }
        mutationTimer = window.setTimeout(() => {
          mutationTimer = null;
          backdropDirtyRef.current = true;
          scheduleRender();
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
    document.addEventListener('visibilitychange', handleVisibilityChange);
    scheduleRender();

    return () => {
      isDestroyed = true;
      scheduleRenderRef.current = null;
      if (mutationTimer !== null) {
        window.clearTimeout(mutationTimer);
      }
      mutationObserver?.disconnect();
      if (!useIosOverlay) {
        dockShell.removeEventListener('touchstart', handleTouchStart);
      }
      document.removeEventListener('scroll', handleScroll, true);
      document.removeEventListener('touchmove', handlePageTouchMove);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      if (animationFrameId !== null) {
        cancelAnimationFrame(animationFrameId);
      }
      renderer.dispose(!isRestoringContextRef.current && !canvas.isConnected);
    };
  }, [glEpoch, canvasEpoch, useIosOverlay]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const dockShell = dockShellRef.current;
    if (!dockShell) return;

    const rect = dockShell.getBoundingClientRect();
    if (rect.width <= 0) return;

    isPointerDownRef.current = true;
    pointerDownXRef.current = e.clientX;
    isDraggingRef.current = false;
    pressTargetRef.current = 1.0;
    cachedDockRectRef.current = {
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
    };
    velocityTrackerRef.current.reset(e.clientX - rect.left, performance.now());

    if (!useIosOverlay) {
      try {
        dockShell.setPointerCapture(e.pointerId);
      } catch {
        void 0;
      }
    }

    const currentTabs = tabsRef.current;
    if (currentTabs.length > 0) {
      const colW = (rect.width - SIDE_PAD * 2) / currentTabs.length;
      const clampedX = Math.max(SIDE_PAD, Math.min(rect.width - SIDE_PAD - 0.001, e.clientX - rect.left));
      const tabIdx = Math.floor((clampedX - SIDE_PAD) / colW);
      const selectedTab = currentTabs[tabIdx];
      if (selectedTab) {
        const nextId = selectedTab.id || selectedTab.path || '';
        if (nextId !== visualActiveTabRef.current) {
          backdropPauseUntilRef.current = performance.now() + 200;
        }
        visualActiveTabRef.current = nextId;
      }
    }

    scheduleRenderRef.current?.();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isPointerDownRef.current) return;
    const dockShell = dockShellRef.current;
    if (!dockShell) return;

    const rect = dockShell.getBoundingClientRect();
    if (rect.width <= 0) return;

    const rawLocalX = e.clientX - rect.left;
    const dx = Math.abs(e.clientX - pointerDownXRef.current);
    if (!isDraggingRef.current && dx > 7) {
      isDraggingRef.current = true;
      if (useIosOverlay) {
        try {
          dockShell.setPointerCapture(e.pointerId);
        } catch {
          void 0;
        }
      }
    }

    if (isDraggingRef.current) {
      const now = performance.now();
      velocityTrackerRef.current.push(rawLocalX, now);
      const velPxPerSec = velocityTrackerRef.current.getVelocity(now) * 1000;

      const currentTabs = tabsRef.current;
      const colW = (rect.width - SIDE_PAD * 2) / Math.max(1, currentTabs.length);
      const minCenter = SIDE_PAD + colW * 0.5;
      const maxCenter = rect.width - SIDE_PAD - colW * 0.5;

      let boundedX = rawLocalX;
      let edgePushX = 0;
      if (rawLocalX < minCenter) {
        const over = rawLocalX - minCenter;
        boundedX = minCenter + rubberBand(over, 34, 0.36);
        edgePushX = rubberBand(over, 10, 0.24);
      } else if (rawLocalX > maxCenter) {
        const over = rawLocalX - maxCenter;
        boundedX = maxCenter + rubberBand(over, 34, 0.36);
        edgePushX = rubberBand(over, 10, 0.24);
      }

      setDragPosition(boundedX, velPxPerSec, edgePushX);

      let nextIdx = 0;
      if (currentTabs.length > 0) {
        const clampedX = Math.max(SIDE_PAD, Math.min(rect.width - SIDE_PAD - 0.001, rawLocalX));
        const tabIdx = Math.floor((clampedX - SIDE_PAD) / colW);
        nextIdx = tabIdx;
        const selectedTab = currentTabs[tabIdx];
        if (selectedTab) {
          const nextVisualId = selectedTab.id || selectedTab.path || '';
          if (nextVisualId && nextVisualId !== visualActiveTabRef.current) {
            triggerHaptic('tick');
          }
          visualActiveTabRef.current = nextVisualId;
        }
      }
      if (workerRef.current) {
        workerRef.current.postMessage({
          type: 'drag',
          x: boundedX,
          velocityX: velPxPerSec,
          edgePushX,
          activeIdx: nextIdx,
        } satisfies DockWorkerInMessage);
      } else {
        scheduleRenderRef.current?.();
      }
    }
  };

  const handlePointerRelease = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isPointerDownRef.current) return;
    const wasDragging = isDraggingRef.current;
    isPointerDownRef.current = false;
    isDraggingRef.current = false;
    pressTargetRef.current = 0.0;

    const dockShell = dockShellRef.current;
    if (dockShell) {
      try {
        if (dockShell.hasPointerCapture(e.pointerId)) {
          dockShell.releasePointerCapture(e.pointerId);
        }
      } catch {
        void 0;
      }
    }

    const rect = dockShell?.getBoundingClientRect();
    if (!rect || rect.width <= 0) {
      scheduleRenderRef.current?.();
      return;
    }

    const currentTabs = tabsRef.current;
    if (currentTabs.length === 0) {
      scheduleRenderRef.current?.();
      return;
    }

    const colW = (rect.width - SIDE_PAD * 2) / currentTabs.length;
    const clampedX = Math.max(SIDE_PAD, Math.min(rect.width - SIDE_PAD - 0.001, e.clientX - rect.left));
    const tabIdx = Math.floor((clampedX - SIDE_PAD) / colW);
    const selectedTab = currentTabs[tabIdx];
    if (selectedTab) {
      const chosenId = selectedTab.id || selectedTab.path || '';
      visualActiveTabRef.current = chosenId;
      if (!isTabActive(selectedTab, activeTabRef.current) || !wasDragging) {
        const isSwitchingTab = !isTabActive(selectedTab, activeTabRef.current);
        activeTabRef.current = chosenId;
        if (isSwitchingTab) {
          if (!wasDragging) {
            triggerHaptic('tap');
          }
          const now = performance.now();
          backdropPauseUntilRef.current = now + 200;
          backdropDirtyRef.current = true;
          backdropTrackUntilRef.current = now + 480;
        }
        startTransition(() => {
          onTabChangeRef.current(chosenId);
        });
      }
    }

    scheduleRenderRef.current?.();
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    isPointerDownRef.current = false;
    isDraggingRef.current = false;
    pressTargetRef.current = 0.0;
    visualActiveTabRef.current = activeTabRef.current;
    const dockShell = dockShellRef.current;
    if (dockShell) {
      try {
        if (dockShell.hasPointerCapture(e.pointerId)) {
          dockShell.releasePointerCapture(e.pointerId);
        }
      } catch {
        void 0;
      }
    }
    scheduleRenderRef.current?.();
  };

  return (
    <div
      ref={dockShellRef}
      id="dock-shell"
      role="tablist"
      aria-label="Navigation Dock"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerRelease}
      onPointerCancel={handlePointerCancel}
      onContextMenu={(e) => e.preventDefault()}
      className={cn(
        'relative h-[58px] cursor-pointer overflow-visible rounded-[29px] border-0 bg-transparent shadow-none select-none',
        isGlFallback && 'border border-(--rule-hairline) bg-(--paper-sheet)/92 px-1.5 shadow-md backdrop-blur-xl',
        className
      )}
      style={{ touchAction: 'none', WebkitTouchCallout: 'none', WebkitUserSelect: 'none' }}
    >
      <div
        ref={boosterRef}
        className="liquid-glass-refresh-booster"
        data-active="false"
        aria-hidden="true"
      />
      <div ref={inactiveSvgRef} className="hidden" aria-hidden="true">
        {tabs.map((tab, idx) => {
          const tabType = resolveTabType(tab);
          const IconComp = getCategoryIcon(tab.icon || FALLBACK_ICON_MAP[tabType] || 'squares-four');
          return <IconComp key={tab.id || idx} weight="regular" />;
        })}
      </div>
      <div ref={activeSvgRef} className="hidden" aria-hidden="true">
        {tabs.map((tab, idx) => {
          const tabType = resolveTabType(tab);
          const IconComp = getCategoryIcon(tab.icon || FALLBACK_ICON_MAP[tabType] || 'squares-four');
          return <IconComp key={tab.id || idx} weight="fill" />;
        })}
      </div>

      <canvas
        key={canvasEpoch}
        ref={canvasRef}
        id="droplet-canvas"
        className={cn(
          'pointer-events-none absolute -inset-x-[18px] -inset-y-5 z-10 h-[calc(100%+40px)] w-[calc(100%+36px)]',
          isGlFallback && 'hidden'
        )}
      />

      <div
        className={cn(
          'absolute inset-0 z-20 flex items-stretch',
          isGlFallback ? 'px-1.5 py-1' : 'pointer-events-none'
        )}
      >
        {tabs.map((tab, idx) => {
          const tabId = tab.id || tab.path || '';
          const active = isTabActive(tab, activeTab);
          const label = resolveTabLabel(tab);
          const tabType = resolveTabType(tab);
          const FallbackIcon = getCategoryIcon(tab.icon || FALLBACK_ICON_MAP[tabType] || 'squares-four');

          if (isGlFallback) {
            return (
              <button
                key={tabId || idx}
                type="button"
                role="tab"
                aria-selected={active}
                title={label}
                aria-label={label}
                onClick={() => {
                  if (!active) {
                    triggerHaptic('tap');
                  }
                  onTabChange(tabId);
                }}
                className={cn(
                  'flex flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-full text-[10px] font-medium transition-colors',
                  active
                    ? 'bg-(--color-accent-bg) font-semibold text-(--color-accent)'
                    : 'text-(--ink-secondary)'
                )}
              >
                <FallbackIcon className="size-4.5 shrink-0" weight={active ? 'fill' : 'regular'} />
                <span className="leading-none">{label}</span>
              </button>
            );
          }

          return (
            <button
              key={tabId || idx}
              type="button"
              role="tab"
              aria-selected={active}
              tabIndex={-1}
              title={label}
              aria-label={label}
              className="pointer-events-none flex-1 opacity-0 outline-none focus:ring-0 focus:outline-none"
            >
              {label}
            </button>
          );
        })}
      </div>
      {!isGlFallback && <IosHapticSwitchOverlay className="z-30 touch-none" />}
    </div>
  );
};

export default LiquidGlassDock;
