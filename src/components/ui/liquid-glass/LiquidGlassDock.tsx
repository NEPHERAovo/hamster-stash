import React, { startTransition, useEffect, useRef, useState } from 'react';
import { useThemeStore } from '../../../stores/useThemeStore';
import { useOverlayStore } from '../../../stores/useOverlayStore';
import { LiquidGlassRenderer } from './LiquidGlassRenderer';
import {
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
import { getSharedLiquidGlassHost } from './SharedLiquidGlassHost';
import { useLiquidSpring } from './useLiquidSpring';
import { safeReleasePointerCapture, safeSetPointerCapture } from './springPhysics';
import { getCategoryIcon } from '../../../utils/categoryIcons';
import { VelocityTracker, rubberBand } from '../../../utils/gesturePhysics';
import { shouldUseIosSwitchOverlay, triggerHaptic } from '../../../utils/haptics';
import { IosHapticSwitchOverlay } from '../IosHapticSwitchOverlay';
import { cn } from '../../../utils/cn';
import { acquireRefreshBoost } from '../../../utils/refreshBoost';
import { isPerfEnabled, recordPerfSpan } from '../../../utils/perfMonitor';

export interface LiquidGlassDockProps {
  tabs: DockTabItem[];
  activeTab: string;
  onTabChange: (tabId: string) => void;
  className?: string;
}

const SIDE_PAD = 4;
const PAD_X = 24;
const PAD_Y = 20;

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
  const releaseBoostRef = useRef<(() => void) | null>(null);
  const inactiveSvgRef = useRef<HTMLDivElement>(null);
  const activeSvgRef = useRef<HTMLDivElement>(null);
  const [isGlFallback, setIsGlFallback] = useState(false);
  const [glEpoch, setGlEpoch] = useState(0);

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
    settleCaptureAt: 0,
    lastPassiveCapture: 0,
    luma: isDark ? 0.1 : 0.92,
    switchStartAt: 0,
    transitionUntil: 0,
    lastTransitionCapture: 0,
    transitionFadeStart: 0,
    awaitingNewRoot: null,
  });
  const lastSwitchInitiatedRef = useRef<{ tabId: string; at: number }>({ tabId: activeTab, at: 0 });
  const cachedDockRectRef = useRef({ left: 0, top: 0, width: 0, height: 0 });
  const backdropBandRef = useRef(createDockBackdropBandState());
  const scheduleRenderRef = useRef<(() => void) | null>(null);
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

  const pauseBackdropForSwitch = (targetTabId: string, settleDelayMs = 460) => {
    const now = performance.now();
    const last = lastSwitchInitiatedRef.current;
    if (last.tabId === targetTabId && now - last.at < 140) {
      return;
    }
    lastSwitchInitiatedRef.current = { tabId: targetTabId, at: now };

    const timing = backdropTimingRef.current;
    timing.switchStartAt = now;
    timing.transitionFadeStart = 0;
    timing.awaitingNewRoot = backdropBandRef.current.scrollRoot;
    timing.pauseUntil = now + 45;
    timing.transitionUntil = now + settleDelayMs;
    timing.lastTransitionCapture = 0;
    timing.dirty = true;
    timing.settleCaptureAt = now + settleDelayMs;
    timing.trackUntil = now + settleDelayMs + 40;
  };

  const visualActiveTabRef = useRef(activeTab);
  useEffect(() => {
    if (!isPointerDownRef.current) {
      const switched = visualActiveTabRef.current !== activeTab;
      visualActiveTabRef.current = activeTab;
      if (switched || lastSwitchInitiatedRef.current.tabId !== activeTab) {
        pauseBackdropForSwitch(activeTab, 460);
      }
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
    backdropTimingRef.current.settleCaptureAt = performance.now() + 260;
    scheduleRenderRef.current?.();
  }, [tabs, isDark]);

  useEffect(() => {
    if (!isOverlayOpen) {
      backdropTimingRef.current.dirty = true;
      backdropTimingRef.current.settleCaptureAt = performance.now() + 240;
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
    const sliceCanvas = document.createElement('canvas');
    const sliceCtx = sliceCanvas.getContext('2d');
    const sliceWrapCanvas = document.createElement('canvas');
    const sliceWrapCtx = sliceWrapCanvas.getContext('2d');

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

      const perfOn = isPerfEnabled();
      const backdropStart = perfOn ? performance.now() : 0;
      const sampledBackdrop = isOverlayOpenRef.current
        ? {
            captured: false,
            fullUpload: false,
            sliceUploads: [],
            valid: backdropBandRef.current.valid,
            luma: backdropTimingRef.current.luma,
            backdropMix: 1.0,
            scaleY: backdropBandRef.current.valid
              ? backdropBandRef.current.stripH / Math.max(1, backdropBandRef.current.bandHeight)
              : 1,
            offsetY: backdropBandRef.current.valid ? backdropBandRef.current.lastOffsetY : 0,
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
            sliceCanvas,
            sliceCtx,
            sliceWrapCanvas,
            sliceWrapCtx,
            band: backdropBandRef.current,
            timing: backdropTimingRef.current,
            canCapture: true,
            supportsRingUpload: renderer.isWebGL2,
          });
      if (sampledBackdrop.captured) {
        if (sampledBackdrop.fullUpload) {
          renderer.uploadBackdropCanvas(backdropCanvas);
        } else {
          let sliceOk = sampledBackdrop.sliceUploads.length > 0;
          for (const seg of sampledBackdrop.sliceUploads) {
            if (!renderer.uploadBackdropSlice(seg.dstY, seg.canvas)) {
              sliceOk = false;
              break;
            }
          }
          if (!sliceOk) {
            backdropTimingRef.current.dirty = true;
          }
        }
        if (perfOn) {
          recordPerfSpan('dock.backdropCapture', performance.now() - backdropStart);
        }
      }
      const {
        isScrollingBackdrop,
        trackingBackdrop,
        scaleY: backdropUvScaleY,
        offsetY: backdropUvOffsetY,
        luma: backdropLuma,
        backdropMix,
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

      const dockR = dockH * 0.5;
      const drawStart = perfOn ? performance.now() : 0;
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
        backdropMix,
        dockShiftX: spring.dockOffsetX,
        backdropUvScaleY,
        backdropUvOffsetY,
        ringWrap: renderer.isWebGL2,
        refraction: 1.5,
        dispersion: 1.32,
        rimStrength: 1.0,
      });
      if (perfOn) {
        recordPerfSpan('dock.webglDraw', performance.now() - drawStart);
      }

      const isAnimating =
        isPointerDownRef.current ||
        isDraggingRef.current ||
        pressTargetRef.current > 0 ||
        trackingBackdrop ||
        backdropMix < 0.999 ||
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

      const boost =
        isPointerDownRef.current ||
        isDraggingRef.current ||
        isScrollingBackdrop ||
        Math.abs(spring.dropletVelX) >= 0.5 ||
        spring.smoothTrigger >= 0.002;
      if (boost && !releaseBoostRef.current) {
        releaseBoostRef.current = acquireRefreshBoost();
      } else if (!boost && releaseBoostRef.current) {
        releaseBoostRef.current();
        releaseBoostRef.current = null;
      }

      if (!isDestroyed && isAnimating) {
        animationFrameId = requestAnimationFrame(render);
      } else if (releaseBoostRef.current) {
        releaseBoostRef.current();
        releaseBoostRef.current = null;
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
        const now = performance.now();
        backdropTimingRef.current.dirty = true;
        backdropTimingRef.current.settleCaptureAt = Math.max(
          backdropTimingRef.current.settleCaptureAt,
          now + 320
        );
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

    const warmupTimer = window.setTimeout(() => {
      if (!isDestroyed) {
        getSharedLiquidGlassHost();
      }
    }, 350);

    return () => {
      isDestroyed = true;
      releaseBoostRef.current?.();
      releaseBoostRef.current = null;
      window.clearTimeout(warmupTimer);
      scheduleRenderRef.current = null;
      detachEnvListeners();
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      if (animationFrameId !== null) {
        cancelAnimationFrame(animationFrameId);
      }
      renderer.dispose(!isRestoringContextRef.current && !canvas.isConnected);
    };
  }, [glEpoch, useIosOverlay]);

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
      scheduleRenderRef.current?.();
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
          pauseBackdropForSwitch(hit.id, 460);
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
        'relative h-[54px] cursor-pointer overflow-visible rounded-[27px] border-0 bg-transparent shadow-none select-none',
        isGlFallback && 'border border-(--rule-hairline) bg-(--paper-sheet)/92 px-1 shadow-md backdrop-blur-xl',
        className
      )}
      style={{ touchAction: 'none', WebkitTouchCallout: 'none', WebkitUserSelect: 'none' }}
    >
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
        ref={canvasRef}
        id="droplet-canvas"
        className={cn(
          'pointer-events-none absolute -inset-x-6 -inset-y-5 z-10 h-[calc(100%+40px)] w-[calc(100%+48px)]',
          isGlFallback && 'hidden'
        )}
      />

      <div
        className={cn(
          'absolute inset-0 z-20 flex items-stretch',
          isGlFallback ? 'p-1' : 'pointer-events-none'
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
