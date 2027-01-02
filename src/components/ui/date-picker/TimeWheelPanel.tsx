import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { nowTime } from '../../../utils/date';
import { cn } from '../../../utils/cn';
import { triggerHaptic } from '../../../utils/haptics';
import { VelocityTracker, rubberBand } from '../../../utils/gesturePhysics';
import { stepDampedSpring } from '../liquid-glass/springPhysics';
import { acquireRefreshBoost } from '../../../utils/refreshBoost';
import { ALL_MINUTES, COMMON_HOURS, TIME_ITEM_HEIGHT } from './datePickerUtils';

interface TimeWheelColumnProps {
  items: string[];
  selectedValue: string;
  onChange: (value: string) => void;
  labelSuffix: string;
}

const TimeWheelColumn: React.FC<TimeWheelColumnProps> = ({
  items,
  selectedValue,
  onChange,
  labelSuffix,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const rafIdRef = useRef<number | null>(null);
  const isMountRef = useRef(true);
  const isUserScrollingRef = useRef(false);
  const isProgrammaticScrollRef = useRef(false);
  const pointerIdRef = useRef<number | null>(null);
  const startYRef = useRef(0);
  const startPosRef = useRef(0);
  const isDraggingRef = useRef(false);
  const suppressClickRef = useRef(false);
  const lastTimeRef = useRef(0);
  const velocityTrackerRef = useRef(new VelocityTracker(90));

  const selectedIndex = useMemo(() => {
    const idx = items.indexOf(selectedValue);
    return idx >= 0 ? idx : 0;
  }, [items, selectedValue]);

  const physicsRef = useRef({
    pos: selectedIndex * TIME_ITEM_HEIGHT,
    vel: 0,
    targetPos: selectedIndex * TIME_ITEM_HEIGHT,
    mode: 'idle' as 'idle' | 'drag' | 'coast' | 'snap',
  });

  const [activeIdx, setActiveIdx] = useState<number>(selectedIndex);
  const activeIdxRef = useRef(selectedIndex);
  const styledCenterIdxRef = useRef(selectedIndex);
  const lastHapticIdxRef = useRef(selectedIndex);
  const frozenScrollTopRef = useRef(selectedIndex * TIME_ITEM_HEIGHT);
  const ignoreScrollTopRef = useRef<number | null>(null);
  const lastEmittedValueRef = useRef<string | null>(null);
  const visibleRangeRef = useRef<[number, number]>([0, items.length - 1]);
  const dragRafRef = useRef<number | null>(null);
  const releaseBoostRef = useRef<(() => void) | null>(null);
  const selectedValueRef = useRef(selectedValue);
  selectedValueRef.current = selectedValue;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const maxScroll = Math.max(0, (items.length - 1) * TIME_ITEM_HEIGHT);

  const applyCylinderProjection = useCallback(
    (scrollPos: number, fullSweep = false, promoteLayers = false) => {
      const centerFloat = scrollPos / TIME_ITEM_HEIGHT;
      const frozenTop = frozenScrollTopRef.current;
      const nodes = itemRefs.current;
      const [prevMin, prevMax] = visibleRangeRef.current;
      const nextMin = Math.max(0, Math.floor(centerFloat) - 3);
      const nextMax = Math.min(nodes.length - 1, Math.ceil(centerFloat) + 3);
      const startI = fullSweep ? 0 : Math.min(prevMin, nextMin);
      const endI = fullSweep ? nodes.length - 1 : Math.max(prevMax, nextMax);
      const centerIdx = Math.max(0, Math.min(nodes.length - 1, Math.round(centerFloat)));
      if (
        (isUserScrollingRef.current || isDraggingRef.current) &&
        centerIdx !== lastHapticIdxRef.current
      ) {
        lastHapticIdxRef.current = centerIdx;
        triggerHaptic('tick');
      }

      const prevCenterIdx = styledCenterIdxRef.current;
      if (fullSweep || centerIdx !== prevCenterIdx) {
        styledCenterIdxRef.current = centerIdx;
        const prevEl = nodes[prevCenterIdx];
        if (prevEl && prevCenterIdx !== centerIdx) {
          prevEl.style.fontWeight = '500';
          prevEl.style.color = 'var(--ink-secondary)';
        }
        const nextEl = nodes[centerIdx];
        if (nextEl) {
          nextEl.style.fontWeight = '700';
          nextEl.style.color = 'var(--ink-solid)';
        }
      }

      for (let i = startI; i <= endI; i++) {
        const el = nodes[i];
        if (!el) continue;
        const delta = i - centerFloat;
        const absDelta = Math.abs(delta);
        if (absDelta > 2.55) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
          el.style.transform = '';
          el.style.willChange = '';
          continue;
        }
        const angleDeg = Math.max(-74, Math.min(74, delta * 29));
        const rad = (angleDeg * Math.PI) / 180;
        const cosA = Math.max(0, Math.cos(rad));
        // Pure GPU translate3d relative to frozen scrollTop avoids WebKit per-frame
        // scrollTop layout/repaint thrashing and integer-pixel scroll quantization.
        const scale = 0.54 + 0.64 * Math.pow(cosA, 1.85);
        const yTranslate = frozenTop - i * TIME_ITEM_HEIGHT + Math.sin(rad) * 58;
        const opacity = Math.max(0.16, Math.pow(cosA, 2.4));
        el.style.pointerEvents = '';
        el.style.willChange = promoteLayers ? 'transform, opacity' : '';
        // Apply translate3d BEFORE perspective so large frozen-scrollTop offsets never push
        // items off the perspective camera axis or invert them during fast flicks.
        el.style.transform = `translate3d(0, ${yTranslate.toFixed(2)}px, 0) perspective(360px) rotateX(${(-angleDeg).toFixed(2)}deg) scale(${scale.toFixed(3)})`;
        el.style.opacity = opacity.toFixed(3);
        if (fullSweep) {
          const isCenter = i === centerIdx;
          el.style.fontWeight = isCenter ? '700' : '500';
          el.style.color = isCenter ? 'var(--ink-solid)' : 'var(--ink-secondary)';
        }
      }

      visibleRangeRef.current = [nextMin, nextMax];
    },
    []
  );

  const commitSettledPosition = useCallback(
    (pos: number, commitChange: boolean) => {
      const clamped = Math.max(0, Math.min(maxScroll, pos));
      const container = containerRef.current;
      frozenScrollTopRef.current = clamped;
      if (container && Math.abs(container.scrollTop - clamped) > 0.25) {
        ignoreScrollTopRef.current = clamped;
        container.scrollTop = clamped;
      }
      applyCylinderProjection(clamped, true, false);
      releaseBoostRef.current?.();
      releaseBoostRef.current = null;

      const centerIdx = Math.max(
        0,
        Math.min(items.length - 1, Math.round(clamped / TIME_ITEM_HEIGHT))
      );
      if (centerIdx !== activeIdxRef.current) {
        activeIdxRef.current = centerIdx;
        setActiveIdx(centerIdx);
      }
      if (commitChange) {
        const nextVal = items[centerIdx];
        if (nextVal && nextVal !== selectedValueRef.current) {
          lastEmittedValueRef.current = nextVal;
          onChangeRef.current(nextVal);
        }
      }
    },
    [applyCylinderProjection, items, maxScroll]
  );

  const stopAnimation = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (dragRafRef.current !== null) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
    releaseBoostRef.current?.();
    releaseBoostRef.current = null;
  }, []);

  const startAnimation = useCallback(() => {
    if (rafIdRef.current !== null) return;
    if (!releaseBoostRef.current) {
      releaseBoostRef.current = acquireRefreshBoost();
    }
    lastTimeRef.current = performance.now();

    const tick = (now: number) => {
      rafIdRef.current = null;
      const dt = Math.min(0.033, Math.max(0.001, (now - lastTimeRef.current) / 1000));
      lastTimeRef.current = now;
      const ph = physicsRef.current;

      if (ph.mode === 'coast') {
        // Exponential deceleration mimicking native iOS UIPickerView friction + boundary rebound.
        ph.pos += ph.vel * dt;
        const outOfBounds = ph.pos < 0 || ph.pos > maxScroll;
        const dragDecay = outOfBounds ? 11.5 : 3.1;
        ph.vel *= Math.exp(-dragDecay * dt);

        if (outOfBounds && Math.abs(ph.vel) < 160) {
          const boundIdx = ph.pos < 0 ? 0 : items.length - 1;
          ph.targetPos = ph.pos < 0 ? 0 : maxScroll;
          ph.mode = 'snap';
          const boundVal = items[boundIdx];
          if (boundVal && boundVal !== selectedValueRef.current) {
            activeIdxRef.current = boundIdx;
            lastEmittedValueRef.current = boundVal;
            onChangeRef.current(boundVal);
          }
        } else if (!outOfBounds && Math.abs(ph.vel) < 95) {
          const snappedIdx = Math.max(
            0,
            Math.min(items.length - 1, Math.round(ph.pos / TIME_ITEM_HEIGHT))
          );
          ph.targetPos = snappedIdx * TIME_ITEM_HEIGHT;
          ph.mode = 'snap';
          const snappedVal = items[snappedIdx];
          if (snappedVal && snappedVal !== selectedValueRef.current) {
            activeIdxRef.current = snappedIdx;
            lastEmittedValueRef.current = snappedVal;
            onChangeRef.current(snappedVal);
          }
        }
        applyCylinderProjection(ph.pos, false, true);
      } else if (ph.mode === 'snap') {
        const [nextPos, nextVel] = stepDampedSpring(ph.pos, ph.vel, ph.targetPos, dt, 0.20, 0.88);
        ph.pos = nextPos;
        ph.vel = nextVel;
        applyCylinderProjection(ph.pos, false, true);

        if (Math.abs(ph.pos - ph.targetPos) < 0.2 && Math.abs(ph.vel) < 1.2) {
          ph.pos = ph.targetPos;
          ph.vel = 0;
          ph.mode = 'idle';
          isUserScrollingRef.current = false;
          isProgrammaticScrollRef.current = false;
          commitSettledPosition(ph.pos, true);
          return;
        }
      } else {
        return;
      }

      rafIdRef.current = requestAnimationFrame(tick);
    };

    rafIdRef.current = requestAnimationFrame(tick);
  }, [applyCylinderProjection, commitSettledPosition, items, maxScroll]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const blockNativeTouchScroll = (e: TouchEvent) => {
      if (e.cancelable) {
        e.preventDefault();
      }
    };
    container.addEventListener('touchmove', blockNativeTouchScroll, { passive: false });
    return () => {
      container.removeEventListener('touchmove', blockNativeTouchScroll);
      stopAnimation();
    };
  }, [stopAnimation]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const targetTop = selectedIndex * TIME_ITEM_HEIGHT;

    if (isMountRef.current) {
      isMountRef.current = false;
      activeIdxRef.current = selectedIndex;
      lastHapticIdxRef.current = selectedIndex;
      setActiveIdx(selectedIndex);
      physicsRef.current.pos = targetTop;
      physicsRef.current.targetPos = targetTop;
      physicsRef.current.vel = 0;
      physicsRef.current.mode = 'idle';
      frozenScrollTopRef.current = targetTop;
      ignoreScrollTopRef.current = targetTop;
      container.scrollTop = targetTop;
      applyCylinderProjection(targetTop, true);
      requestAnimationFrame(() => {
        if (containerRef.current) {
          frozenScrollTopRef.current = targetTop;
          ignoreScrollTopRef.current = targetTop;
          containerRef.current.scrollTop = targetTop;
          applyCylinderProjection(targetTop, true);
        }
      });
      return;
    }

    if (isDraggingRef.current) return;
    if (lastEmittedValueRef.current !== null && selectedValue === lastEmittedValueRef.current) {
      lastEmittedValueRef.current = null;
      return;
    }
    lastEmittedValueRef.current = null;

    isUserScrollingRef.current = false;
    activeIdxRef.current = selectedIndex;
    lastHapticIdxRef.current = selectedIndex;
    setActiveIdx(selectedIndex);

    if (Math.abs(physicsRef.current.pos - targetTop) > 1.5) {
      isProgrammaticScrollRef.current = true;
      physicsRef.current.targetPos = targetTop;
      physicsRef.current.vel = 0;
      physicsRef.current.mode = 'snap';
      startAnimation();
    } else {
      physicsRef.current.pos = targetTop;
      physicsRef.current.targetPos = targetTop;
      physicsRef.current.vel = 0;
      physicsRef.current.mode = 'idle';
      frozenScrollTopRef.current = targetTop;
      ignoreScrollTopRef.current = targetTop;
      container.scrollTop = targetTop;
      applyCylinderProjection(targetTop, true);
    }
  }, [selectedIndex, selectedValue, applyCylinderProjection, startAnimation]);

  // Preserve native scroll event support for accessibility and JSDOM scroll tests.
  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const scrollTop = e.currentTarget.scrollTop;
    if (
      ignoreScrollTopRef.current !== null &&
      Math.abs(scrollTop - ignoreScrollTopRef.current) < 1.5
    ) {
      ignoreScrollTopRef.current = null;
      return;
    }
    ignoreScrollTopRef.current = null;
    if (isDraggingRef.current || physicsRef.current.mode !== 'idle') return;
    frozenScrollTopRef.current = scrollTop;
    physicsRef.current.pos = scrollTop;
    physicsRef.current.targetPos = scrollTop;
    applyCylinderProjection(scrollTop, true);

    const centerIdx = Math.max(
      0,
      Math.min(items.length - 1, Math.round(scrollTop / TIME_ITEM_HEIGHT))
    );
    if (centerIdx !== activeIdxRef.current) {
      activeIdxRef.current = centerIdx;
      setActiveIdx(centerIdx);
      const targetVal = items[centerIdx];
      if (targetVal && targetVal !== selectedValueRef.current) {
        lastEmittedValueRef.current = targetVal;
        onChangeRef.current(targetVal);
      }
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    stopAnimation();
    pointerIdRef.current = e.pointerId;
    startYRef.current = e.clientY;
    startPosRef.current = physicsRef.current.pos;
    isDraggingRef.current = false;
    suppressClickRef.current = false;
    isUserScrollingRef.current = true;
    isProgrammaticScrollRef.current = false;
    physicsRef.current.vel = 0;
    velocityTrackerRef.current.reset(e.clientY, performance.now());
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    const dy = e.clientY - startYRef.current;
    if (!isDraggingRef.current && Math.abs(dy) > 4) {
      isDraggingRef.current = true;
      suppressClickRef.current = true;
      physicsRef.current.mode = 'drag';
      try {
        containerRef.current?.setPointerCapture(e.pointerId);
      } catch {
        void 0;
      }
      if (!releaseBoostRef.current) {
        releaseBoostRef.current = acquireRefreshBoost();
      }
    }
    if (!isDraggingRef.current) return;

    velocityTrackerRef.current.push(e.clientY, performance.now());
    const rawPos = startPosRef.current - dy;
    let boundedPos = rawPos;
    if (rawPos < 0) {
      boundedPos = rubberBand(rawPos, 56, 0.42);
    } else if (rawPos > maxScroll) {
      boundedPos = maxScroll + rubberBand(rawPos - maxScroll, 56, 0.42);
    }
    physicsRef.current.pos = boundedPos;
    if (dragRafRef.current === null) {
      dragRafRef.current = requestAnimationFrame(() => {
        dragRafRef.current = null;
        applyCylinderProjection(physicsRef.current.pos, false, true);
      });
    }
  };

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== e.pointerId) return;
    try {
      if (containerRef.current?.hasPointerCapture(e.pointerId)) {
        containerRef.current.releasePointerCapture(e.pointerId);
      }
    } catch {
      void 0;
    }
    const wasDrag = isDraggingRef.current;
    pointerIdRef.current = null;
    isDraggingRef.current = false;

    if (!wasDrag) {
      isUserScrollingRef.current = false;
      return;
    }

    const velPxPerSec = -velocityTrackerRef.current.getVelocity(performance.now()) * 1000;
    const clampedVel = Math.max(-2400, Math.min(2400, velPxPerSec));
    const ph = physicsRef.current;

    if (Math.abs(clampedVel) > 110 && ph.pos >= 0 && ph.pos <= maxScroll) {
      ph.vel = clampedVel;
      ph.mode = 'coast';
    } else {
      const snappedIdx = Math.max(
        0,
        Math.min(items.length - 1, Math.round(ph.pos / TIME_ITEM_HEIGHT))
      );
      ph.targetPos = snappedIdx * TIME_ITEM_HEIGHT;
      ph.vel = clampedVel * 0.25;
      ph.mode = 'snap';
      const snappedVal = items[snappedIdx];
      if (snappedVal && snappedVal !== selectedValueRef.current) {
        activeIdxRef.current = snappedIdx;
        setActiveIdx(snappedIdx);
        lastEmittedValueRef.current = snappedVal;
        onChangeRef.current(snappedVal);
      }
    }
    startAnimation();
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    isUserScrollingRef.current = true;
    isProgrammaticScrollRef.current = false;
    const ph = physicsRef.current;
    const impulse = Math.max(-680, Math.min(680, e.deltaY * 5.2));
    ph.vel = Math.max(-1800, Math.min(1800, ph.vel * 0.55 + impulse));
    ph.mode = 'coast';
    startAnimation();
  };

  const handleItemClick = (idx: number) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    const targetVal = items[idx];
    if (!targetVal) return;
    isUserScrollingRef.current = false;
    isProgrammaticScrollRef.current = true;
    activeIdxRef.current = idx;
    setActiveIdx(idx);
    lastEmittedValueRef.current = targetVal;
    onChangeRef.current(targetVal);

    const targetTop = idx * TIME_ITEM_HEIGHT;
    physicsRef.current.targetPos = targetTop;
    physicsRef.current.vel = 0;
    physicsRef.current.mode = 'snap';
    startAnimation();
  };

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishPointer}
      onPointerCancel={finishPointer}
      onWheel={handleWheel}
      className="no-scrollbar h-40 flex-1 overflow-x-hidden overflow-y-auto select-none"
      style={{ touchAction: 'none', WebkitTouchCallout: 'none', WebkitUserSelect: 'none' }}
    >
      <div className="pointer-events-none h-16 shrink-0" aria-hidden="true" />
      {items.map((item, idx) => {
        const isSelected = idx === activeIdx;
        return (
          <button
            key={item}
            ref={(el) => {
              itemRefs.current[idx] = el;
            }}
            type="button"
            aria-label={`${item}${labelSuffix}`}
            data-selected={isSelected}
            onClick={() => handleItemClick(idx)}
            className={cn(
              'flex h-8 w-full cursor-pointer items-center justify-center font-mono text-[16px]',
              isSelected
                ? 'font-bold text-(--ink-solid)'
                : 'font-medium text-(--ink-secondary)'
            )}
          >
            {item}
          </button>
        );
      })}
      <div className="pointer-events-none h-16 shrink-0" aria-hidden="true" />
    </div>
  );
};

export interface TimeWheelPanelProps {
  selectedTime: string;
  onChangeTime: (nextTime: string) => void;
}

export const TimeWheelPanel: React.FC<TimeWheelPanelProps> = ({
  selectedTime,
  onChangeTime,
}) => {
  const [rawH = '00', rawM = '00'] = selectedTime.split(':');
  const curH = rawH.padStart(2, '0');
  const curM = rawM.padStart(2, '0');
  const latestHourRef = useRef(curH);
  const latestMinuteRef = useRef(curM);
  latestHourRef.current = curH;
  latestMinuteRef.current = curM;

  const handleHourChange = useCallback(
    (h: string) => {
      const nextH = h.padStart(2, '0');
      latestHourRef.current = nextH;
      onChangeTime(`${nextH}:${latestMinuteRef.current}`);
    },
    [onChangeTime]
  );

  const handleMinuteChange = useCallback(
    (m: string) => {
      const nextM = m.padStart(2, '0');
      latestMinuteRef.current = nextM;
      onChangeTime(`${latestHourRef.current}:${nextM}`);
    },
    [onChangeTime]
  );

  return (
    <div className="date-picker-divider mt-3.5 border-t border-dashed border-(--rule-hairline)/60 pt-2.5">
      <div className="no-scrollbar flex items-center gap-1 overflow-x-auto pb-2 select-none">
        {['现在', '08:00', '12:00', '18:00', '20:00'].map((preset) => (
          <button
            key={preset}
            type="button"
            onClick={() => onChangeTime(preset === '现在' ? nowTime() : preset)}
            className={cn(
              'shrink-0 cursor-pointer rounded-(--badge-radius) px-2.5 py-0.5 font-mono text-[11px] transition-colors',
              preset !== '现在' && selectedTime === preset
                ? 'bg-(--btn-primary-bg) font-semibold text-(--btn-primary-fg)'
                : 'bg-(--paper-sunken)/70 text-(--ink-secondary) hover:bg-(--paper-sunken) hover:text-(--ink-primary)'
            )}
          >
            {preset}
          </button>
        ))}
      </div>

      <div className="time-wheel-shell relative flex h-40 w-full items-center overflow-hidden rounded-(--radius-sm) border border-(--rule-hairline) bg-(--paper-sunken)/30 select-none">
        <div
          className="time-wheel-lens pointer-events-none absolute inset-x-1.5 top-16 h-8 border-y border-dashed border-(--rule-hairline) bg-(--paper-sheet)/40"
          aria-hidden="true"
        />

        <div
          className="flex size-full items-center overflow-hidden"
          style={{
            maskImage:
              'linear-gradient(to bottom, transparent 0%, black 26%, black 74%, transparent 100%)',
            WebkitMaskImage:
              'linear-gradient(to bottom, transparent 0%, black 26%, black 74%, transparent 100%)',
          }}
        >
          <TimeWheelColumn
            items={COMMON_HOURS}
            selectedValue={curH}
            onChange={handleHourChange}
            labelSuffix="时"
          />

          <div className="flex h-full w-4 shrink-0 items-center justify-center font-mono text-base font-bold text-(--ink-solid) select-none">
            :
          </div>

          <TimeWheelColumn
            items={ALL_MINUTES}
            selectedValue={curM}
            onChange={handleMinuteChange}
            labelSuffix="分"
          />
        </div>
      </div>
    </div>
  );
};
