import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useThemeStore } from '../../../stores/useThemeStore';
import { cn } from '../../../utils/cn';
import { shouldUseIosSwitchOverlay, triggerHaptic } from '../../../utils/haptics';
import { IosHapticSwitchOverlay } from '../IosHapticSwitchOverlay';
import { rubberBand } from '../../../utils/gesturePhysics';
import {
  resetViscoelasticControl,
  safeReleasePointerCapture,
  safeSetPointerCapture,
  stepDampedSpring,
  stepViscoelasticControl,
} from './springPhysics';
import { getCachedPath2D } from './drawDockTexture';
import { getSharedLiquidGlassHost } from './SharedLiquidGlassHost';
import { acquireRefreshBoost } from '../../../utils/refreshBoost';
import type { SegToggleOption, SegToggleProps } from '../SegToggle';

const PAD_X = 10;
const PAD_Y = 10;

function paintSegmentedContent<T extends string | number>(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  trackW: number,
  trackH: number,
  buttons: Array<{ left: number; width: number }>,
  btnEls: (HTMLButtonElement | null)[],
  options: SegToggleOption<T>[],
  size: 'xs' | 'sm' | 'md',
  dpr: number,
  isDark: boolean
): void {
  if (trackW <= 0 || trackH <= 0) return;

  const canvasW = trackW + PAD_X * 2;
  const canvasH = trackH + PAD_Y * 2;
  const pxW = Math.max(1, Math.round(canvasW * dpr));
  const pxH = Math.max(1, Math.round(canvasH * dpr));

  if (canvas.width !== pxW || canvas.height !== pxH) {
    canvas.width = pxW;
    canvas.height = pxH;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, canvasW, canvasH);

  const fontSize = size === 'md' ? 13.5 : 13;
  const countFontSize = 10;
  const fontFamily =
    '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif';
  const inkColor = isDark ? '#F5F6F8' : '#111318';
  const cy = PAD_Y + trackH * 0.5;

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  for (let i = 0; i < options.length; i++) {
    const opt = options[i];
    const btn = btnEls[i];
    const slot = buttons[i];
    if (!opt || !btn || !slot) continue;
    const btnW = slot.width;
    if (btnW <= 0) continue;

    const cx = PAD_X + slot.left + btnW * 0.5;

    ctx.font = `600 ${fontSize}px ${fontFamily}`;
    const labelW = ctx.measureText(opt.label).width;

    let countW = 0;
    const countText = opt.count !== undefined ? String(opt.count) : '';
    if (countText) {
      ctx.font = `500 ${countFontSize}px ${fontFamily}`;
      countW = ctx.measureText(countText).width + 3;
    }

    const svgEl = btn.querySelector('svg');
    const iconSize = svgEl ? 13 : 0;
    const iconGap = svgEl ? 4 : 0;
    const availW = Math.max(12, btnW - 8);
    const maxLabelW = Math.max(8, availW - iconSize - iconGap - countW);
    const clampedLabelW = Math.min(labelW, maxLabelW);
    const totalW = iconSize + iconGap + clampedLabelW + countW;
    let cursorX = cx - totalW * 0.5;

    if (svgEl && typeof Path2D !== 'undefined') {
      const vb = (svgEl.getAttribute('viewBox') || '0 0 256 256').split(/[\s,]+/).map(Number);
      const vbW = vb[2] || 256;
      const vbH = vb[3] || 256;
      const scale = iconSize / Math.max(vbW, vbH);
      ctx.save();
      ctx.translate(cursorX, cy - iconSize * 0.5);
      ctx.scale(scale, scale);
      ctx.fillStyle = inkColor;
      const paths = svgEl.querySelectorAll('path');
      for (const p of paths) {
        const d = p.getAttribute('d');
        if (d) {
          ctx.fill(getCachedPath2D(d));
        }
      }
      ctx.restore();
      cursorX += iconSize + iconGap;
    }

    ctx.fillStyle = inkColor;
    ctx.font = `600 ${fontSize}px ${fontFamily}`;
    ctx.textAlign = 'left';
    ctx.fillText(opt.label, cursorX, cy + 0.5, maxLabelW);
    cursorX += clampedLabelW;

    if (countText) {
      ctx.save();
      ctx.globalAlpha = 0.62;
      ctx.font = `500 ${countFontSize}px ${fontFamily}`;
      ctx.fillText(countText, cursorX + 3, cy + 1);
      ctx.restore();
    }
  }
}

export function LiquidGlassSegToggle<T extends string | number>({
  options,
  value,
  onChange,
  size = 'md',
  fullWidth = true,
  className,
}: SegToggleProps<T>) {
  const isDark = useThemeStore((s) => s.isDark);
  const useIosOverlay = shouldUseIosSwitchOverlay();
  const trackRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const contentCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef(0);
  const dragPointerIdRef = useRef<number | null>(null);
  const isDraggingRef = useRef(false);
  const pointerDownXRef = useRef(0);
  const pressTargetRef = useRef(0);
  const suppressClickRef = useRef(false);
  const contentDirtyRef = useRef(true);
  const contentVersionRef = useRef(0);
  const releaseBoostRef = useRef<(() => void) | null>(null);
  const cachedMetricsRef = useRef<{
    trackW: number;
    trackH: number;
    buttons: Array<{ left: number; width: number }>;
  }>({ trackW: 0, trackH: 0, buttons: [] });
  const dragTrackRectRef = useRef<{ left: number; width: number } | null>(null);
  const [glActive, setGlActive] = useState(false);

  const isDarkRef = useRef(isDark);
  isDarkRef.current = isDark;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const sizeRef = useRef(size);
  sizeRef.current = size;

  const optionsSignature = options
    .map((o) => `${String(o.value)}\u001f${o.label}\u001f${o.count ?? ''}\u001f${o.icon ? '1' : '0'}`)
    .join('\u001e');

  const activeIdx = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );
  const activeIdxRef = useRef(activeIdx);
  activeIdxRef.current = activeIdx;
  const dragHoveredIdxRef = useRef(activeIdx);

  const springRef = useRef({
    initialized: false,
    x: 0,
    vx: 0,
    w: 0,
    vw: 0,
    targetX: 0,
    targetW: 0,
    trigger: 0,
    triggerV: 0,
    deform: 0,
    deformV: 0,
    flowSkew: 0,
    flowSkewV: 0,
  });

  const refreshMetrics = useCallback(() => {
    const track = trackRef.current;
    if (!track) return false;
    const trackW = track.offsetWidth;
    const trackH = track.offsetHeight;
    if (trackW <= 0 || trackH <= 0) return false;
    const inset = sizeRef.current === 'xs' ? 2.5 : 3;
    const innerW = Math.max(1, trackW - inset * 2);
    const curOpts = optionsRef.current;
    const rawWidths: number[] = [];
    let rawSum = 0;
    for (let i = 0; i < curOpts.length; i++) {
      const w = btnRefs.current[i]?.offsetWidth || 0;
      rawWidths.push(w);
      rawSum += w;
    }
    const buttons: Array<{ left: number; width: number }> = [];
    let cursor = inset;
    for (let i = 0; i < curOpts.length; i++) {
      const frac = rawSum > 0 ? rawWidths[i] / rawSum : 1 / Math.max(1, curOpts.length);
      const width =
        i === curOpts.length - 1 ? Math.max(1, trackW - inset - cursor) : innerW * frac;
      buttons.push({ left: cursor, width });
      cursor += width;
    }
    cachedMetricsRef.current = { trackW, trackH, buttons };
    return true;
  }, []);

  const renderFrame = useCallback(() => {
    const track = trackRef.current;
    const targetCanvas = canvasRef.current;
    if (!track || !targetCanvas) return false;
    const host = getSharedLiquidGlassHost();
    if (!host) return false;

    if (cachedMetricsRef.current.trackW <= 0 || cachedMetricsRef.current.trackH <= 0) {
      if (!refreshMetrics()) return false;
    }
    const { trackW, trackH, buttons } = cachedMetricsRef.current;
    if (trackW <= 0 || trackH <= 0) return false;

    const dpr = Math.max(1.5, Math.min(window.devicePixelRatio || 1, 3));
    const dark = isDarkRef.current;

    if (!contentCanvasRef.current) {
      contentCanvasRef.current = document.createElement('canvas');
    }
    const contentCanvas = contentCanvasRef.current;
    if (contentDirtyRef.current) {
      const cCtx = contentCanvas.getContext('2d');
      if (cCtx) {
        paintSegmentedContent(
          contentCanvas,
          cCtx,
          trackW,
          trackH,
          buttons,
          btnRefs.current,
          optionsRef.current,
          sizeRef.current,
          dpr,
          dark
        );
        contentVersionRef.current += 1;
      }
      contentDirtyRef.current = false;
    }

    const s = springRef.current;
    const pad = sizeRef.current === 'xs' ? 2.5 : 3;
    const baseHalfH = Math.max(10, trackH * 0.5 - pad);
    const stretchX = s.deform >= 0 ? s.deform * 7.5 : s.deform * 5.0;
    const narrowY = s.deform >= 0 ? s.deform * 3.2 : s.deform * 2.4;
    const thumbHalfH = Math.max(
      baseHalfH - 2,
      baseHalfH + s.trigger * 4.5 - narrowY
    );
    const thumbHalfW = Math.max(
      14,
      s.w * 0.5 + s.trigger * 4.0 + stretchX
    );

    const trackColor: [number, number, number, number] = dark
      ? [0.165, 0.169, 0.192, 0.90]
      : [0.902, 0.906, 0.922, 0.88];
    const pageColor: [number, number, number] = dark
      ? [0.0, 0.0, 0.0]
      : [0.949, 0.949, 0.969];

    return host.renderTo(targetCanvas, {
      mode: 'segmented',
      canvasW: trackW + PAD_X * 2,
      canvasH: trackH + PAD_Y * 2,
      dpr,
      isDark: dark,
      trackCx: PAD_X + trackW * 0.5,
      trackCy: PAD_Y + trackH * 0.5,
      trackHalfW: trackW * 0.5,
      trackHalfH: trackH * 0.5,
      trackRadius: trackH * 0.5,
      thumbCx: PAD_X + s.x + s.w * 0.5,
      thumbCy: PAD_Y + trackH * 0.5,
      thumbHalfW,
      thumbHalfH,
      thumbRadius: thumbHalfH,
      trigger: Math.min(1.0, Math.max(0.0, s.trigger)),
      deform: s.deform,
      flowSkew: s.flowSkew,
      velocityX: s.vx,
      trackColor,
      pageColor,
      contentCanvas,
      contentVersion: contentVersionRef.current,
    });
  }, [refreshMetrics]);

  const stopLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    releaseBoostRef.current?.();
    releaseBoostRef.current = null;
  }, []);

  const runLoop = useCallback(() => {
    if (rafRef.current !== null) return;
    if (!releaseBoostRef.current) {
      releaseBoostRef.current = acquireRefreshBoost();
    }
    lastTimeRef.current = performance.now();

    const tick = (now: number) => {
      rafRef.current = null;
      const dt = Math.min(0.033, Math.max(0.001, (now - lastTimeRef.current) / 1000));
      lastTimeRef.current = now;
      const s = springRef.current;

      const prevVx = s.vx;
      const posResp = isDraggingRef.current ? 0.08 : 0.42;
      const posDamp = isDraggingRef.current ? 0.86 : 0.68;
      const [nx, nvx] = stepDampedSpring(s.x, s.vx, s.targetX, dt, posResp, posDamp);
      const [nw, nvw] = stepDampedSpring(s.w, s.vw, s.targetW, dt, 0.28, 0.82);
      const accel = (nvx - prevVx) / dt;
      s.x = nx;
      s.vx = nvx;
      s.w = nw;
      s.vw = nvw;

      const distEnergy = Math.min(1.0, Math.abs(s.targetX - s.x) / Math.max(18, s.targetW * 0.6));
      const velEnergy = Math.min(1.0, Math.abs(nvx) / 140);
      const reboundEnergy = Math.min(0.75, Math.abs(s.deform) * 0.9);
      const rawTrigger = Math.min(
        1.0,
        Math.max(pressTargetRef.current, isDraggingRef.current ? 1.0 : Math.max(velEnergy, distEnergy * 0.9, reboundEnergy))
      );
      const speedNorm = Math.tanh(Math.abs(nvx) / 300);
      const braking = Math.abs(nvx) > 15 && accel * Math.sign(nvx) < -200 ? Math.tanh(Math.abs(accel) / 1800) * 0.65 : 0;
      const targetDeform = (speedNorm - braking) * Math.min(1.0, Math.max(s.trigger, distEnergy));
      const targetSkew = Math.tanh(nvx / 280) * Math.min(1.0, Math.max(s.trigger, velEnergy));
      stepViscoelasticControl(s, {
        dt,
        rawTrigger,
        targetDeform,
        targetSkew,
        triggerMax: 1.08,
        deformMin: -0.55,
        deformResp: 0.24,
        deformDamp: 0.44,
        skewResp: 0.22,
        skewDamp: 0.62,
      });

      renderFrame();

      const settled =
        !isDraggingRef.current &&
        pressTargetRef.current <= 0 &&
        Math.abs(s.x - s.targetX) < 0.12 &&
        Math.abs(s.vx) < 0.5 &&
        Math.abs(s.w - s.targetW) < 0.12 &&
        s.trigger < 0.004 &&
        Math.abs(s.deform) < 0.004 &&
        Math.abs(s.flowSkew) < 0.004;

      if (settled) {
        s.x = s.targetX;
        s.vx = 0;
        s.w = s.targetW;
        s.vw = 0;
        resetViscoelasticControl(s);
        renderFrame();
        releaseBoostRef.current?.();
        releaseBoostRef.current = null;
        return;
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  }, [renderFrame]);

  const measureAndSync = useCallback(
    (idx: number, immediate: boolean) => {
      if (!refreshMetrics()) return;
      const btnMetric = cachedMetricsRef.current.buttons[idx];
      if (!btnMetric || btnMetric.width <= 0) return;

      const nextX = btnMetric.left;
      const nextW = btnMetric.width;
      const s = springRef.current;
      s.targetX = nextX;
      s.targetW = nextW;

      if (immediate || !s.initialized) {
        s.initialized = true;
        s.x = nextX;
        s.vx = 0;
        s.w = nextW;
        s.vw = 0;
        const ok = renderFrame();
        setGlActive(ok);
      } else {
        runLoop();
      }
    },
    [refreshMetrics, renderFrame, runLoop]
  );

  useLayoutEffect(() => {
    contentDirtyRef.current = true;
    if (dragPointerIdRef.current === null) {
      measureAndSync(activeIdxRef.current, !springRef.current.initialized);
    }
  }, [optionsSignature, isDark, size, measureAndSync]);

  useLayoutEffect(() => {
    if (dragPointerIdRef.current === null) {
      measureAndSync(activeIdx, !springRef.current.initialized);
    }
  }, [activeIdx, measureAndSync]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    const handleTouchStart = (e: TouchEvent) => {
      if (e.cancelable) {
        e.preventDefault();
      }
    };
    if (!useIosOverlay) {
      track.addEventListener('touchstart', handleTouchStart, { passive: false });
    }

    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (cancelled) return;
        contentDirtyRef.current = true;
        if (dragPointerIdRef.current === null) {
          measureAndSync(activeIdxRef.current, true);
        }
      });
    }

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        contentDirtyRef.current = true;
        if (dragPointerIdRef.current === null) {
          measureAndSync(activeIdxRef.current, true);
        }
      });
      ro.observe(track);
    }

    return () => {
      cancelled = true;
      if (!useIosOverlay) {
        track.removeEventListener('touchstart', handleTouchStart);
      }
      ro?.disconnect();
      stopLoop();
    };
  }, [measureAndSync, stopLoop, useIosOverlay]);

  const resolveLocalX = (clientX: number): number => {
    const { trackW } = cachedMetricsRef.current;
    let rect = dragTrackRectRef.current;
    if (!rect) {
      const track = trackRef.current;
      if (!track) return 0;
      const measured = track.getBoundingClientRect();
      rect = { left: measured.left, width: measured.width };
    }
    if (rect.width <= 0 || trackW <= 0) return 0;
    return ((clientX - rect.left) / rect.width) * trackW;
  };

  const resolveIndexFromLocalX = (localX: number): number => {
    const { trackW, buttons } = cachedMetricsRef.current;
    if (options.length === 0 || trackW <= 0) return activeIdx;
    const clampedX = Math.max(0, Math.min(trackW, localX));
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < buttons.length; i++) {
      const btn = buttons[i];
      if (!btn || btn.width <= 0) continue;
      if (clampedX >= btn.left && clampedX <= btn.left + btn.width) {
        return i;
      }
      const center = btn.left + btn.width * 0.5;
      const dist = Math.abs(clampedX - center);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    return bestIdx;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const track = trackRef.current;
    if (!track || options.length === 0) return;
    refreshMetrics();
    const measuredRect = track.getBoundingClientRect();
    dragTrackRectRef.current = { left: measuredRect.left, width: measuredRect.width };
    dragPointerIdRef.current = e.pointerId;
    pointerDownXRef.current = e.clientX;
    isDraggingRef.current = false;
    suppressClickRef.current = false;
    pressTargetRef.current = 1.0;

    const pressedIdx = resolveIndexFromLocalX(resolveLocalX(e.clientX));
    dragHoveredIdxRef.current = pressedIdx;
    const pressedBtn = cachedMetricsRef.current.buttons[pressedIdx];
    if (pressedBtn && pressedBtn.width > 0) {
      springRef.current.targetX = pressedBtn.left;
      springRef.current.targetW = pressedBtn.width;
    }

    if (!useIosOverlay) {
      safeSetPointerCapture(track, e.pointerId);
    }
    runLoop();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragPointerIdRef.current !== e.pointerId) return;
    const track = trackRef.current;
    if (!track) return;
    const dx = Math.abs(e.clientX - pointerDownXRef.current);
    if (!isDraggingRef.current && dx > 5) {
      isDraggingRef.current = true;
      suppressClickRef.current = true;
      if (useIosOverlay) {
        safeSetPointerCapture(track, e.pointerId);
      }
    }
    if (!isDraggingRef.current) return;

    const { trackW, buttons } = cachedMetricsRef.current;
    if (trackW <= 0) return;

    const localX = resolveLocalX(e.clientX);
    const hoveredIdx = resolveIndexFromLocalX(localX);
    if (hoveredIdx !== dragHoveredIdxRef.current) {
      dragHoveredIdxRef.current = hoveredIdx;
      triggerHaptic('tick');
    }
    const hoveredBtn = buttons[hoveredIdx];
    const s = springRef.current;
    if (hoveredBtn && hoveredBtn.width > 0) {
      s.targetW = hoveredBtn.width;
    }

    const pad = size === 'xs' ? 2.5 : 3;
    const minX = pad;
    const maxX = Math.max(minX, trackW - pad - s.targetW);
    const rawX = localX - s.targetW * 0.5;
    let bounded = rawX;
    if (rawX < minX) {
      bounded = minX + rubberBand(rawX - minX, 22, 0.35);
    } else if (rawX > maxX) {
      bounded = maxX + rubberBand(rawX - maxX, 22, 0.35);
    }
    s.targetX = bounded;
    runLoop();
  };

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>, commit: boolean) => {
    if (dragPointerIdRef.current !== e.pointerId) return;
    safeReleasePointerCapture(trackRef.current, e.pointerId);
    const wasDrag = isDraggingRef.current;
    const finalLocalX = resolveLocalX(e.clientX);
    dragPointerIdRef.current = null;
    dragTrackRectRef.current = null;
    isDraggingRef.current = false;
    pressTargetRef.current = 0;

    if (commit) {
      const targetIdx = resolveIndexFromLocalX(finalLocalX);
      const chosen = options[targetIdx];
      if (chosen && (chosen.value !== value || !wasDrag)) {
        suppressClickRef.current = true;
        if (chosen.value !== value && !wasDrag) {
          triggerHaptic('tap');
        }
        onChange(chosen.value);
      }
      measureAndSync(targetIdx, false);
    } else {
      measureAndSync(activeIdxRef.current, false);
    }
  };

  const sizeStyles = {
    xs: 'text-xs py-1 px-2',
    sm: 'text-[13px] py-1.5 px-3',
    md: 'text-[13.5px] py-2 px-3.5',
  };

  return (
    <div
      ref={trackRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishPointer(e, true)}
      onPointerCancel={(e) => finishPointer(e, false)}
      onContextMenu={(e) => e.preventDefault()}
      className={cn(
        'relative inline-flex cursor-pointer items-center overflow-visible rounded-(--toggle-radius) select-none',
        glActive
          ? 'border-0'
          : 'seg-toggle-track border border-(--rule-hairline) bg-(--toggle-bg)',
        size === 'xs' ? 'p-[2.5px]' : 'p-[3px]',
        fullWidth && 'w-full',
        className
      )}
      style={{
        touchAction: 'none',
        WebkitTouchCallout: 'none',
        WebkitUserSelect: 'none',
        userSelect: 'none',
      }}
    >
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute -inset-[10px] z-10 size-[calc(100%+20px)]',
          !glActive && 'hidden'
        )}
      />
      {options.map((option, idx) => {
        const isSelected = option.value === value;
        const fallbackClass = isSelected
          ? 'bg-(--toggle-active-bg) text-(--toggle-active-fg) shadow-xs'
          : 'text-(--ink-tertiary) hover:text-(--ink-primary)';
        return (
          <button
            key={String(option.value)}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            aria-pressed={isSelected}
            data-seg-btn="true"
            data-selected={isSelected}
            onClick={() => {
              if (suppressClickRef.current) {
                suppressClickRef.current = false;
                return;
              }
              if (option.value !== value) {
                triggerHaptic('tap');
              }
              onChange(option.value);
            }}
            className={cn(
              'relative z-20 inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-(--toggle-item-radius) font-medium whitespace-nowrap tabular-nums',
              sizeStyles[size],
              glActive ? 'pointer-events-none opacity-0' : fallbackClass
            )}
          >
            {option.icon && <span className="flex shrink-0 items-center">{option.icon}</span>}
            <span className="inline-flex items-baseline gap-0.5">
              <span>{option.label}</span>
              {option.count !== undefined && (
                <span
                  className={cn(
                    'font-mono text-[10px] leading-none font-normal tabular-nums',
                    isSelected ? 'opacity-65' : 'opacity-70'
                  )}
                >
                  {option.count}
                </span>
              )}
            </span>
          </button>
        );
      })}
      <IosHapticSwitchOverlay className="z-30 touch-none" />
    </div>
  );
}
