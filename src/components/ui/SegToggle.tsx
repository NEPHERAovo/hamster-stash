import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '../../utils/cn';
import { stepDampedSpring } from './liquid-glass/springPhysics';

export interface SegToggleOption<T extends string | number> {
  value: T;
  label: string;
  count?: number;
  icon?: React.ReactNode;
}

export interface SegToggleProps<T extends string | number> {
  options: SegToggleOption<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: 'xs' | 'sm' | 'md';
  fullWidth?: boolean;
  className?: string;
}

export function SegToggle<T extends string | number>({
  options,
  value,
  onChange,
  size = 'md',
  fullWidth = true,
  className,
}: SegToggleProps<T>) {
  const trackRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef(0);
  const dragPointerIdRef = useRef<number | null>(null);
  const isDraggingRef = useRef(false);
  const pointerDownXRef = useRef(0);
  const suppressClickRef = useRef(false);
  const [isPressed, setIsPressed] = useState(false);

  const springRef = useRef({
    initialized: false,
    x: 0,
    vx: 0,
    w: 0,
    vw: 0,
    targetX: 0,
    targetW: 0,
    deform: 0,
    deformV: 0,
  });

  const activeIdx = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );

  const applyThumbTransform = useCallback(() => {
    const thumb = thumbRef.current;
    const s = springRef.current;
    if (!thumb || s.w <= 0) return;
    const scaleX = 1 + Math.max(-0.08, Math.min(0.14, s.deform * 0.14));
    const scaleY = 1 - Math.max(-0.08, Math.min(0.10, s.deform * 0.09));
    thumb.style.opacity = '1';
    thumb.style.width = `${s.w.toFixed(2)}px`;
    thumb.style.transform = `translate3d(${s.x.toFixed(2)}px, 0, 0) scale(${scaleX.toFixed(3)}, ${scaleY.toFixed(3)})`;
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

      const response = isDraggingRef.current ? 0.09 : 0.34;
      const damping = isDraggingRef.current ? 0.86 : 0.72;
      const [nx, nvx] = stepDampedSpring(s.x, s.vx, s.targetX, dt, response, damping);
      const [nw, nvw] = stepDampedSpring(s.w, s.vw, s.targetW, dt, 0.28, 0.82);

      const accel = (nvx - s.vx) / dt;
      s.x = nx;
      s.vx = nvx;
      s.w = nw;
      s.vw = nvw;

      const speedNorm = Math.tanh(Math.abs(nvx) / 420);
      const braking = Math.abs(nvx) > 15 && accel * Math.sign(nvx) < -240 ? 0.38 : 0;
      const targetDeform = speedNorm - braking;
      const [nd, ndv] = stepDampedSpring(s.deform, s.deformV, targetDeform, dt, 0.22, 0.48);
      s.deform = nd;
      s.deformV = ndv;

      applyThumbTransform();

      const settled =
        !isDraggingRef.current &&
        Math.abs(s.x - s.targetX) < 0.15 &&
        Math.abs(s.vx) < 0.6 &&
        Math.abs(s.w - s.targetW) < 0.15 &&
        Math.abs(s.deform) < 0.004 &&
        Math.abs(s.deformV) < 0.02;

      if (settled) {
        s.x = s.targetX;
        s.vx = 0;
        s.w = s.targetW;
        s.vw = 0;
        s.deform = 0;
        s.deformV = 0;
        applyThumbTransform();
        return;
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  }, [applyThumbTransform]);

  const measureTarget = useCallback(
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
        s.deform = 0;
        s.deformV = 0;
        applyThumbTransform();
      } else {
        runLoop();
      }
    },
    [applyThumbTransform, runLoop]
  );

  useLayoutEffect(() => {
    measureTarget(activeIdx, !springRef.current.initialized);
  }, [activeIdx, options.length, measureTarget]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (!isDraggingRef.current) {
        measureTarget(activeIdx, true);
      }
    });
    ro.observe(track);
    return () => {
      ro.disconnect();
      stopLoop();
    };
  }, [activeIdx, measureTarget, stopLoop]);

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
    if (!track || options.length <= 1) return;
    dragPointerIdRef.current = e.pointerId;
    pointerDownXRef.current = e.clientX;
    isDraggingRef.current = false;
    suppressClickRef.current = false;
    setIsPressed(true);
    try {
      track.setPointerCapture(e.pointerId);
    } catch {
      void 0;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragPointerIdRef.current !== e.pointerId) return;
    const track = trackRef.current;
    if (!track) return;
    const dx = Math.abs(e.clientX - pointerDownXRef.current);
    if (!isDraggingRef.current && dx > 6) {
      isDraggingRef.current = true;
      suppressClickRef.current = true;
    }
    if (!isDraggingRef.current) return;

    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;
    const s = springRef.current;
    const halfW = s.targetW * 0.5;
    const pad = size === 'xs' ? 2 : 4;
    const minX = pad;
    const maxX = Math.max(minX, rect.width - pad - s.targetW);
    const rawX = e.clientX - rect.left - halfW;
    s.targetX = Math.max(minX - 4, Math.min(maxX + 4, rawX));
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
    setIsPressed(false);

    if (commit && wasDrag) {
      const finalIdx = resolveIndexFromClientX(e.clientX);
      const chosen = options[finalIdx];
      if (chosen && chosen.value !== value) {
        onChange(chosen.value);
      }
      measureTarget(finalIdx, false);
    } else {
      measureTarget(activeIdx, false);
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
      data-pressed={isPressed}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishPointer(e, true)}
      onPointerCancel={(e) => finishPointer(e, false)}
      className={cn(
        'seg-toggle-track relative inline-flex items-center rounded-(--toggle-radius) border border-(--rule-hairline) bg-(--toggle-bg) transition-colors duration-200 select-none',
        size === 'xs' ? 'p-0.5' : 'p-1',
        fullWidth && 'w-full',
        className
      )}
      style={{ touchAction: 'pan-y' }}
    >
      <div
        ref={thumbRef}
        aria-hidden="true"
        data-pressed={isPressed}
        className={cn(
          'seg-toggle-thumb pointer-events-none absolute left-0 z-0 rounded-(--toggle-item-radius) opacity-0 will-change-transform',
          size === 'xs' ? 'inset-y-0.5' : 'inset-y-1'
        )}
      />
      {options.map((option, idx) => {
        const isSelected = option.value === value;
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
              'seg-toggle-item relative z-10 inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-(--toggle-item-radius) font-medium whitespace-nowrap tabular-nums transition-[color,background-color,box-shadow] duration-150',
              sizeStyles[size],
              isSelected
                ? 'bg-(--toggle-active-bg) text-(--toggle-active-fg) shadow-xs'
                : 'text-(--ink-tertiary) hover:text-(--ink-primary)'
            )}
          >
            {option.icon && (
              <span className="flex shrink-0 items-center">{option.icon}</span>
            )}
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

export default SegToggle;
