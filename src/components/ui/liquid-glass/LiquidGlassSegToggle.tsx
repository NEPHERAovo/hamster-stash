import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useThemeStore } from '../../../stores/useThemeStore';
import { cn } from '../../../utils/cn';
import { VelocityTracker, rubberBand } from '../../../utils/gesturePhysics';
import { stepDampedSpring } from './springPhysics';
import { getSharedLiquidGlassHost } from './SharedLiquidGlassHost';
import type { SegToggleOption, SegToggleProps } from '../SegToggle';

const PAD_X = 10;
const PAD_Y = 10;

function paintSegmentedContent<T extends string | number>(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  trackEl: HTMLElement,
  btnEls: (HTMLButtonElement | null)[],
  options: SegToggleOption<T>[],
  size: 'xs' | 'sm' | 'md',
  dpr: number,
  isDark: boolean
): void {
  const trackRect = trackEl.getBoundingClientRect();
  if (trackRect.width <= 0 || trackRect.height <= 0) return;

  const canvasW = trackRect.width + PAD_X * 2;
  const canvasH = trackRect.height + PAD_Y * 2;
  const pxW = Math.max(1, Math.round(canvasW * dpr));
  const pxH = Math.max(1, Math.round(canvasH * dpr));

  if (canvas.width !== pxW || canvas.height !== pxH) {
    canvas.width = pxW;
    canvas.height = pxH;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, canvasW, canvasH);

  const fontSize = size === 'md' ? 13 : 12;
  const countFontSize = 10;
  const fontFamily =
    '"Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif';
  const inkColor = isDark ? '#F5F6F8' : '#111318';

  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';

  for (let i = 0; i < options.length; i++) {
    const opt = options[i];
    const btn = btnEls[i];
    if (!opt || !btn) continue;
    const br = btn.getBoundingClientRect();
    if (br.width <= 0) continue;

    const cx = PAD_X + (br.left - trackRect.left) + br.width * 0.5;
    const cy = PAD_Y + (br.top - trackRect.top) + br.height * 0.5;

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
    const totalW = iconSize + iconGap + labelW + countW;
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
          ctx.fill(new Path2D(d));
        }
      }
      ctx.restore();
      cursorX += iconSize + iconGap;
    }

    ctx.fillStyle = inkColor;
    ctx.font = `600 ${fontSize}px ${fontFamily}`;
    ctx.textAlign = 'left';
    ctx.fillText(opt.label, cursorX, cy + 0.5);
    cursorX += labelW;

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
  const velocityTrackerRef = useRef(new VelocityTracker(85));
  const [glActive, setGlActive] = useState(false);

  const isDarkRef = useRef(isDark);
  isDarkRef.current = isDark;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const sizeRef = useRef(size);
  sizeRef.current = size;

  const activeIdx = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );
  const activeIdxRef = useRef(activeIdx);
  activeIdxRef.current = activeIdx;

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

  const renderFrame = useCallback(() => {
    const track = trackRef.current;
    const targetCanvas = canvasRef.current;
    if (!track || !targetCanvas) return false;
    const host = getSharedLiquidGlassHost();
    if (!host) return false;

    const rect = track.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;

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
          track,
          btnRefs.current,
          optionsRef.current,
          sizeRef.current,
          dpr,
          dark
        );
      }
      contentDirtyRef.current = false;
    }

    const s = springRef.current;
    const pad = sizeRef.current === 'xs' ? 2 : 3;
    const baseHalfH = Math.max(10, rect.height * 0.5 - pad);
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
      ? [0.13, 0.14, 0.18, 0.88]
      : [0.905, 0.915, 0.935, 0.86];
    const pageColor: [number, number, number] = dark
      ? [0.055, 0.060, 0.075]
      : [0.955, 0.953, 0.972];

    return host.renderTo(targetCanvas, {
      mode: 'segmented',
      canvasW: rect.width + PAD_X * 2,
      canvasH: rect.height + PAD_Y * 2,
      dpr,
      isDark: dark,
      trackCx: PAD_X + rect.width * 0.5,
      trackCy: PAD_Y + rect.height * 0.5,
      trackHalfW: rect.width * 0.5,
      trackHalfH: rect.height * 0.5,
      trackRadius: rect.height * 0.5,
      thumbCx: PAD_X + s.x + s.w * 0.5,
      thumbCy: PAD_Y + rect.height * 0.5,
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
    });
  }, []);

  const stopLoop = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  const runLoop = useCallback(() => {
    if (rafRef.current !== null) return;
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
      const [nt, ntv] = stepDampedSpring(
        s.trigger,
        s.triggerV,
        rawTrigger,
        dt,
        rawTrigger > s.trigger ? 0.14 : 0.28,
        0.84
      );
      s.trigger = Math.max(0, Math.min(1.08, nt));
      s.triggerV = ntv;

      const speedNorm = Math.tanh(Math.abs(nvx) / 300);
      const braking = Math.abs(nvx) > 15 && accel * Math.sign(nvx) < -200 ? Math.tanh(Math.abs(accel) / 1800) * 0.65 : 0;
      const targetDeform = (speedNorm - braking) * Math.min(1.0, Math.max(s.trigger, distEnergy));
      const [nd, ndv] = stepDampedSpring(s.deform, s.deformV, targetDeform, dt, 0.24, 0.44);
      s.deform = Math.max(-0.55, Math.min(1.0, nd));
      s.deformV = ndv;

      const targetSkew = Math.tanh(nvx / 280) * Math.min(1.0, Math.max(s.trigger, velEnergy));
      const [nsk, nskv] = stepDampedSpring(s.flowSkew, s.flowSkewV, targetSkew, dt, 0.22, 0.62);
      s.flowSkew = Math.max(-1.0, Math.min(1.0, nsk));
      s.flowSkewV = nskv;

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
        s.trigger = 0;
        s.triggerV = 0;
        s.deform = 0;
        s.deformV = 0;
        s.flowSkew = 0;
        s.flowSkewV = 0;
        renderFrame();
        return;
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  }, [renderFrame]);

  const measureAndSync = useCallback(
    (idx: number, immediate: boolean) => {
      const track = trackRef.current;
      const btn = btnRefs.current[idx];
      if (!track || !btn) return;
      const trackRect = track.getBoundingClientRect();
      const btnRect = btn.getBoundingClientRect();
      if (trackRect.width <= 0 || btnRect.width <= 0) return;

      const nextX = btnRect.left - trackRect.left;
      const nextW = btnRect.width;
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
    [renderFrame, runLoop]
  );

  useLayoutEffect(() => {
    contentDirtyRef.current = true;
    measureAndSync(activeIdx, !springRef.current.initialized);
  }, [activeIdx, options, isDark, size, measureAndSync]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;

    // Suppress iOS Safari long-press text magnifier loupe on the interactive segmented control.
    const handleTouchStart = (e: TouchEvent) => {
      if (e.cancelable) {
        e.preventDefault();
      }
    };
    track.addEventListener('touchstart', handleTouchStart, { passive: false });

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        contentDirtyRef.current = true;
        if (!isDraggingRef.current) {
          measureAndSync(activeIdxRef.current, true);
        }
      });
      ro.observe(track);
    }

    return () => {
      track.removeEventListener('touchstart', handleTouchStart);
      ro?.disconnect();
      stopLoop();
    };
  }, [measureAndSync, stopLoop]);

  const resolveIndexFromClientX = (clientX: number): number => {
    const track = trackRef.current;
    if (!track || options.length === 0) return activeIdx;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return activeIdx;
    const rel = Math.max(0, Math.min(rect.width - 0.01, clientX - rect.left));
    return Math.min(options.length - 1, Math.floor((rel / rect.width) * options.length));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const track = trackRef.current;
    if (!track || options.length === 0) return;
    dragPointerIdRef.current = e.pointerId;
    pointerDownXRef.current = e.clientX;
    isDraggingRef.current = false;
    suppressClickRef.current = false;
    pressTargetRef.current = 1.0;
    velocityTrackerRef.current.reset(e.clientX, performance.now());
    try {
      track.setPointerCapture(e.pointerId);
    } catch {
      void 0;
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
    }
    if (!isDraggingRef.current) return;

    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;
    velocityTrackerRef.current.push(e.clientX, performance.now());

    const s = springRef.current;
    const pad = size === 'xs' ? 2 : 4;
    const minX = pad;
    const maxX = Math.max(minX, rect.width - pad - s.targetW);
    const rawX = e.clientX - rect.left - s.targetW * 0.5;
    let bounded = rawX;
    if (rawX < minX) {
      bounded = minX + rubberBand(rawX - minX, 22, 0.35);
    } else if (rawX > maxX) {
      bounded = maxX + rubberBand(rawX - maxX, 22, 0.35);
    }
    s.targetX = bounded;
    runLoop();

    const hoveredIdx = resolveIndexFromClientX(e.clientX);
    const hovered = options[hoveredIdx];
    if (hovered && hovered.value !== value) {
      onChange(hovered.value);
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>, commit: boolean) => {
    if (dragPointerIdRef.current !== e.pointerId) return;
    const track = trackRef.current;
    if (track) {
      try {
        if (track.hasPointerCapture(e.pointerId)) {
          track.releasePointerCapture(e.pointerId);
        }
      } catch {
        void 0;
      }
    }
    const wasDrag = isDraggingRef.current;
    dragPointerIdRef.current = null;
    isDraggingRef.current = false;
    pressTargetRef.current = 0;

    if (commit) {
      const targetIdx = resolveIndexFromClientX(e.clientX);
      const chosen = options[targetIdx];
      if (chosen && (chosen.value !== value || !wasDrag)) {
        suppressClickRef.current = true;
        onChange(chosen.value);
      }
      measureAndSync(targetIdx, false);
    } else {
      measureAndSync(activeIdxRef.current, false);
    }
  };

  const sizeStyles = {
    xs: 'text-xs py-1 px-1.5',
    sm: 'text-xs py-1 px-2.5',
    md: 'text-sm py-1.5 px-3.5',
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
        !glActive && 'seg-toggle-track border border-(--rule-hairline) bg-(--toggle-bg)',
        size === 'xs' ? 'p-0.5' : 'p-1',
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
            data-selected={isSelected}
            onClick={() => {
              if (suppressClickRef.current) {
                suppressClickRef.current = false;
                return;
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
    </div>
  );
}
