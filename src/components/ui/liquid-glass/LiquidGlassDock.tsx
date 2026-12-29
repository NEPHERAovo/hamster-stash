import React, { startTransition, useEffect, useRef, useState } from 'react';
import { useThemeStore } from '../../../stores/useThemeStore';
import { useOverlayStore } from '../../../stores/useOverlayStore';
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
import {
  attachDockEnvironmentListeners,
  createDockBackdropBandState,
  sampleDockBackdropFrame,
  type DockBackdropTimingState,
} from './dockBackdropController';
import type { DockWorkerInMessage, DockWorkerOutMessage } from './liquidGlassDock.worker';
import { useLiquidSpring } from './useLiquidSpring';
import { safeReleasePointerCapture, safeSetPointerCapture } from './springPhysics';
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
  const isOverlayOpen = useOverlayStore((s) => s.openSubPageCount > 0 || s.openModalCount > 0);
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
  const isOverlayOpenRef = useRef(isOverlayOpen);
  isOverlayOpenRef.current = isOverlayOpen;

  const isPointerDownRef = useRef(false);
  const pointerDownXRef = useRef(0);
  const isDraggingRef = useRef(false);
  const pressTargetRef = useRef(0);
  const texturesDirtyRef = useRef(true);
  const backdropTimingRef = useRef<DockBackdropTimingState>({
    dirty: true,
    trackUntil: 0,
    scrollTrackUntil: 0,
    pauseUntil: 0,
    lastPassiveCapture: 0,
    luma: isDark ? 0.1 : 0.92,
  });
  const cachedDockRectRef = useRef({ left: 0, top: 0, width: 0, height: 0 });
  const backdropBandRef = useRef(createDockBackdropBandState());
  const scheduleRenderRef = useRef<(() => void) | null>(null);
  const workerRef = useRef<Worker | null>(null);
  const workerDisabledRef = useRef(false);
  const isRestoringContextRef = useRef(false);
  const velocityTrackerRef = useRef(new VelocityTracker(85));

  const resolveTabAtClientX = (rect: { left: number; width: number }, clientX: number) => {
    const currentTabs = tabsRef.current;
    if (currentTabs.length === 0 || rect.width <= 0) return null;
    const colW = (rect.width - SIDE_PAD * 2) / currentTabs.length;
    const clampedX = Math.max(SIDE_PAD, Math.min(rect.width - SIDE_PAD - 0.001, clientX - rect.left));
    const idx = Math.floor((clampedX - SIDE_PAD) / colW);
    const tab = currentTabs[idx];
    return tab ? { idx, tab, id: tab.id || tab.path || '' } : null;
  };

  const pauseBackdropForSwitch = (trackDurationMs = 460) => {
    const now = performance.now();
    backdropTimingRef.current.pauseUntil = now + 60;
    backdropTimingRef.current.dirty = true;
    backdropTimingRef.current.trackUntil = now + trackDurationMs;
  };

  const visualActiveTabRef = useRef(activeTab);
  useEffect(() => {
    if (!isPointerDownRef.current) {
      visualActiveTabRef.current = activeTab;
      // Pause DOM-walking backdrop sampling during the initial launch/glide so iOS Safari
      // never stalls on getComputedStyle() while the new tab mounts.
      pauseBackdropForSwitch(460);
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
    backdropTimingRef.current.dirty = true;
    backdropTimingRef.current.trackUntil = performance.now() + 260;
    scheduleRenderRef.current?.();
  }, [tabs, isDark]);

  useEffect(() => {
    if (!isOverlayOpen) {
      backdropTimingRef.current.dirty = true;
      backdropTimingRef.current.trackUntil = performance.now() + 220;
      scheduleRenderRef.current?.();
    }
  }, [isOverlayOpen]);

  useEffect(() => {
    const dockShell = dockShellRef.current;
    if (!dockShell || typeof ResizeObserver === 'undefined') return;

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0 && entry.contentRect.height > 0) {
          const r = dockShell.getBoundingClientRect();
          cachedDockRectRef.current = { left: r.left, top: r.top, width: r.width, height: r.height };
          texturesDirtyRef.current = true;
          backdropBandRef.current.valid = false;
          backdropTimingRef.current.dirty = true;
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
        if (isDestroyed || !workerReady || isOverlayOpenRef.current) return;
        const rect = cachedDockRectRef.current;
        if (rect.width <= 0 || rect.height <= 0) return;

        const sampled = sampleDockBackdropFrame({
          now,
          rect,
          padX: PAD_X,
          padY: PAD_Y,
          isDark: isDarkRef.current,
          dockShell,
          backdropCanvas,
          backdropCtx,
          band: backdropBandRef.current,
          timing: backdropTimingRef.current,
          canCapture: !backdropUploadPending,
        });

        if (sampled.captured) {
          backdropUploadPending = true;
          const capturedCanvasH = rect.height + PAD_Y * 2;
          void createImageBitmap(backdropCanvas)
            .then((bitmap) => {
              backdropUploadPending = false;
              if (isDestroyed) {
                bitmap.close();
                return;
              }
              postToWorker(
                {
                  type: 'backdrop',
                  bitmap,
                  luma: sampled.luma,
                  bandId: sampled.bandId,
                  capturedScrollTop: sampled.capturedScrollTop,
                  overscanTop: sampled.overscanTop,
                  bandHeight: sampled.bandHeight,
                  canvasH: capturedCanvasH,
                },
                [bitmap]
              );
              if (pumpRafId === null && (backdropTimingRef.current.dirty || sampled.trackingBackdrop)) {
                pumpRafId = requestAnimationFrame(pumpBackdrop);
              }
            })
            .catch(() => {
              backdropUploadPending = false;
              if (!isDestroyed && pumpRafId === null) {
                pumpRafId = requestAnimationFrame(pumpBackdrop);
              }
            });
        } else if (sampled.valid) {
          postToWorker({
            type: 'scrollUv',
            bandId: sampled.bandId,
            currentScrollTop: sampled.currentScrollTop,
            canvasH: rect.height + PAD_Y * 2,
            scrolling: sampled.isScrollingBackdrop,
          });
        }

        if (!isDestroyed && (sampled.trackingBackdrop || backdropTimingRef.current.dirty)) {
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

      const wakePump = () => {
        if (pumpRafId === null && workerReady) {
          pumpRafId = requestAnimationFrame(pumpBackdrop);
        }
      };

      const detachEnvListeners = attachDockEnvironmentListeners({
        dockShell,
        useIosOverlay,
        onScrollWake: (untilMs) => {
          backdropTimingRef.current.scrollTrackUntil = untilMs;
          wakePump();
        },
        onMutationDirty: () => {
          backdropTimingRef.current.dirty = true;
          wakePump();
        },
        onVisibilityChange: (hidden) => {
          postToWorker({ type: 'visibility', hidden });
          if (!hidden) {
            texturesDirtyRef.current = true;
            backdropTimingRef.current.dirty = true;
            scheduleWorkerSync();
          } else if (pumpRafId !== null) {
            cancelAnimationFrame(pumpRafId);
            pumpRafId = null;
          }
        },
      });

      return () => {
        isDestroyed = true;
        workerRef.current = null;
        scheduleRenderRef.current = null;
        detachEnvListeners();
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
        backdropTimingRef.current.dirty = true;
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

      const sampledBackdrop = isOverlayOpenRef.current
        ? {
            captured: false,
            valid: backdropBandRef.current.valid,
            luma: backdropTimingRef.current.luma,
            scaleY: 1,
            offsetY: 0,
            isScrollingBackdrop: false,
            trackingBackdrop: false,
          }
        : sampleDockBackdropFrame({
            now,
            rect,
            padX: PAD_X,
            padY: PAD_Y,
            isDark: currentIsDark,
            dockShell,
            backdropCanvas,
            backdropCtx,
            band: backdropBandRef.current,
            timing: backdropTimingRef.current,
            canCapture: true,
          });
      if (sampledBackdrop.captured) {
        renderer.uploadBackdropCanvas(backdropCanvas);
      }
      const {
        isScrollingBackdrop,
        trackingBackdrop,
        scaleY: backdropUvScaleY,
        offsetY: backdropUvOffsetY,
        luma: backdropLuma,
      } = sampledBackdrop;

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
        backdropLuma,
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
        backdropTimingRef.current.dirty ||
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

    const detachEnvListeners = attachDockEnvironmentListeners({
      dockShell,
      useIosOverlay,
      onScrollWake: (untilMs) => {
        backdropTimingRef.current.scrollTrackUntil = untilMs;
        scheduleRender();
      },
      onMutationDirty: () => {
        backdropTimingRef.current.dirty = true;
        scheduleRender();
      },
      onVisibilityChange: (hidden) => {
        if (!hidden) {
          texturesDirtyRef.current = true;
          backdropTimingRef.current.dirty = true;
          scheduleRender();
        } else if (animationFrameId !== null) {
          cancelAnimationFrame(animationFrameId);
          animationFrameId = null;
        }
      },
    });
    scheduleRender();

    return () => {
      isDestroyed = true;
      scheduleRenderRef.current = null;
      detachEnvListeners();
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
      safeSetPointerCapture(dockShell, e.pointerId);
    }

    const hit = resolveTabAtClientX(rect, e.clientX);
    if (hit) {
      if (hit.id !== visualActiveTabRef.current) {
        backdropTimingRef.current.pauseUntil = performance.now() + 60;
      }
      visualActiveTabRef.current = hit.id;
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
        safeSetPointerCapture(dockShell, e.pointerId);
      }
    }

    if (isDraggingRef.current) {
      const now = performance.now();
      velocityTrackerRef.current.push(rawLocalX, now);
      const velPxPerSec = velocityTrackerRef.current.getVelocity(now) * 1000;

      const colW = (rect.width - SIDE_PAD * 2) / Math.max(1, tabsRef.current.length);
      const minCenter = SIDE_PAD + colW * 0.5;
      const maxCenter = rect.width - SIDE_PAD - colW * 0.5;

      let boundedX = rawLocalX;
      let edgePushX = 0;
      if (rawLocalX < minCenter || rawLocalX > maxCenter) {
        const anchor = rawLocalX < minCenter ? minCenter : maxCenter;
        const over = rawLocalX - anchor;
        boundedX = anchor + rubberBand(over, 34, 0.36);
        edgePushX = rubberBand(over, 10, 0.24);
      }

      setDragPosition(boundedX, velPxPerSec, edgePushX);

      const hit = resolveTabAtClientX(rect, e.clientX);
      if (hit) {
        if (hit.id && hit.id !== visualActiveTabRef.current) {
          triggerHaptic('tick');
        }
        visualActiveTabRef.current = hit.id;
      }
      if (workerRef.current) {
        workerRef.current.postMessage({
          type: 'drag',
          x: boundedX,
          velocityX: velPxPerSec,
          edgePushX,
          activeIdx: hit?.idx ?? 0,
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
    safeReleasePointerCapture(dockShell, e.pointerId);

    const rect = dockShell?.getBoundingClientRect();
    const hit = rect ? resolveTabAtClientX(rect, e.clientX) : null;
    if (hit) {
      visualActiveTabRef.current = hit.id;
      if (!isTabActive(hit.tab, activeTabRef.current) || !wasDragging) {
        const isSwitchingTab = !isTabActive(hit.tab, activeTabRef.current);
        activeTabRef.current = hit.id;
        if (isSwitchingTab) {
          if (!wasDragging) triggerHaptic('tap');
          pauseBackdropForSwitch(480);
        }
        startTransition(() => {
          onTabChangeRef.current(hit.id);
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
    safeReleasePointerCapture(dockShellRef.current, e.pointerId);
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
