import React, { useState, useRef, useEffect, useCallback } from 'react';
import { cn } from '../../utils/cn';
import { triggerHaptic } from '../../utils/haptics';
import { IosHapticSwitchOverlay } from './IosHapticSwitchOverlay';
import {
  SPRING_OUT_EASE,
  VelocityTracker,
  computeSettleDuration,
  rubberBand,
} from '../../utils/gesturePhysics';
import { acquireRefreshBoost } from '../../utils/refreshBoost';

export interface SwipeAction {
  label: string;
  icon?: React.ReactNode;
  title?: string;
  onClick: (e: React.MouseEvent) => void;
  className?: string;
}

export interface SwipeableRowProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  action?: SwipeAction;
  enabled?: boolean;
  onClick?: () => void;
  actionWidth?: number;
  isOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  containerClassName?: string;
}

export const SwipeableRow: React.FC<SwipeableRowProps> = ({
  children,
  action,
  enabled = true,
  onClick,
  actionWidth = 76,
  isOpen,
  onOpenChange,
  className,
  containerClassName,
  ...rest
}) => {
  const [settledOffset, setSettledOffset] = useState(0);
  const [settleMs, setSettleMs] = useState(240);

  const contentRef = useRef<HTMLDivElement>(null);
  const actionRef = useRef<HTMLDivElement>(null);
  const isDraggingRef = useRef(false);
  const isHorizontalRef = useRef(false);
  const hasSwipedRef = useRef(false);
  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const currentOffsetRef = useRef(0);
  const pendingOffsetRef = useRef(0);
  const dragRafRef = useRef<number | null>(null);
  const releaseBoostRef = useRef<(() => void) | null>(null);
  const boostTimerRef = useRef<number | null>(null);
  const velocityRef = useRef(new VelocityTracker(90));
  const lastSwipeTimeRef = useRef(0);
  const crossedThresholdRef = useRef(false);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  const canSwipe = enabled && Boolean(action);

  const releaseBoost = useCallback(() => {
    if (boostTimerRef.current !== null) {
      window.clearTimeout(boostTimerRef.current);
      boostTimerRef.current = null;
    }
    releaseBoostRef.current?.();
    releaseBoostRef.current = null;
  }, []);

  const holdBoost = useCallback(
    (durationMs?: number) => {
      if (!releaseBoostRef.current) {
        releaseBoostRef.current = acquireRefreshBoost();
      }
      if (boostTimerRef.current !== null) {
        window.clearTimeout(boostTimerRef.current);
        boostTimerRef.current = null;
      }
      if (durationMs !== undefined) {
        boostTimerRef.current = window.setTimeout(() => {
          boostTimerRef.current = null;
          releaseBoost();
        }, durationMs);
      }
    },
    [releaseBoost]
  );

  const applyOffsetToDom = useCallback(
    (nextOffset: number, animateMs: number | null) => {
      const contentEl = contentRef.current;
      const actionEl = actionRef.current;
      const transition =
        animateMs === null ? 'none' : `transform ${animateMs}ms ${SPRING_OUT_EASE}`;
      if (contentEl) {
        contentEl.style.willChange = animateMs === null || animateMs > 0 ? 'transform' : '';
        contentEl.style.transition = transition;
        contentEl.style.transform = `translate3d(${nextOffset}px, 0, 0)`;
      }
      if (actionEl) {
        const actionTranslate = Math.max(0, actionWidth + nextOffset);
        const actionOpacity = nextOffset === 0 ? 0 : Math.min(1, Math.abs(nextOffset) / 30);
        actionEl.style.transition =
          animateMs === null
            ? 'none'
            : `transform ${animateMs}ms ${SPRING_OUT_EASE}, opacity 200ms ease`;
        actionEl.style.transform = `translate3d(${actionTranslate}px, 0, 0)`;
        actionEl.style.opacity = String(actionOpacity);
      }
    },
    [actionWidth]
  );

  useEffect(() => {
    return () => {
      if (dragRafRef.current !== null) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
      releaseBoost();
    };
  }, [releaseBoost]);

  useEffect(() => {
    if (isOpen !== undefined) {
      const target = isOpen ? -actionWidth : 0;
      if (currentOffsetRef.current !== target && !isDraggingRef.current) {
        currentOffsetRef.current = target;
        setSettledOffset(target);
        applyOffsetToDom(target, 240);
      }
    }
  }, [isOpen, actionWidth, applyOffsetToDom]);

  useEffect(() => {
    if (!canSwipe && currentOffsetRef.current !== 0) {
      currentOffsetRef.current = 0;
      setSettledOffset(0);
      applyOffsetToDom(0, 0);
      onOpenChangeRef.current?.(false);
    }
  }, [canSwipe, applyOffsetToDom]);

  const handleDragStart = useCallback(
    (clientX: number, clientY: number) => {
      if (!canSwipe) return;
      isDraggingRef.current = true;
      isHorizontalRef.current = false;
      hasSwipedRef.current = false;
      startXRef.current = clientX - currentOffsetRef.current;
      startYRef.current = clientY;
      crossedThresholdRef.current = currentOffsetRef.current <= -actionWidth / 2;
      velocityRef.current.reset(currentOffsetRef.current, performance.now());
    },
    [canSwipe, actionWidth]
  );

  const handleDragMove = useCallback(
    (clientX: number, clientY: number, preventDefault?: () => void) => {
      if (!isDraggingRef.current) return;
      const rawDx = clientX - startXRef.current;
      const deltaY = Math.abs(clientY - startYRef.current);
      const deltaX = Math.abs(clientX - (startXRef.current + currentOffsetRef.current));

      if (!isHorizontalRef.current) {
        if (deltaY > deltaX && deltaY > 6) {
          isDraggingRef.current = false;
          return;
        }
        if (deltaX > 6) {
          isHorizontalRef.current = true;
          hasSwipedRef.current = true;
          holdBoost();
          if (rawDx < -6) {
            onOpenChangeRef.current?.(true);
          }
        }
      }

      if (isHorizontalRef.current) {
        preventDefault?.();
        let newOffset = rawDx;
        if (newOffset > 0) {
          newOffset = rubberBand(newOffset, 48, 0.25);
        } else if (newOffset < -actionWidth) {
          const overflow = -newOffset - actionWidth;
          newOffset = -actionWidth - rubberBand(overflow, 140, 0.48);
        }
        currentOffsetRef.current = newOffset;
        pendingOffsetRef.current = newOffset;
        const crossedThreshold = newOffset <= -actionWidth / 2;
        if (crossedThreshold && !crossedThresholdRef.current) {
          triggerHaptic('tap');
        }
        crossedThresholdRef.current = crossedThreshold;
        velocityRef.current.push(newOffset, performance.now());

        if (dragRafRef.current === null) {
          dragRafRef.current = requestAnimationFrame(() => {
            dragRafRef.current = null;
            applyOffsetToDom(pendingOffsetRef.current, null);
          });
        }
      }
    },
    [actionWidth, applyOffsetToDom, holdBoost]
  );

  const handleDragEnd = useCallback(() => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    if (dragRafRef.current !== null) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }

    if (hasSwipedRef.current) {
      lastSwipeTimeRef.current = Date.now();
    }

    const vx = velocityRef.current.getVelocity(performance.now());
    let shouldOpen: boolean;
    if (vx < -0.35) {
      shouldOpen = currentOffsetRef.current < -16;
    } else if (vx > 0.35) {
      shouldOpen = false;
    } else {
      shouldOpen = currentOffsetRef.current < -actionWidth / 2;
    }

    const target = shouldOpen ? -actionWidth : 0;
    const duration = computeSettleDuration(target - currentOffsetRef.current, vx, 190, 300);
    setSettleMs(duration);
    currentOffsetRef.current = target;
    setSettledOffset(target);
    applyOffsetToDom(target, duration);
    if (hasSwipedRef.current) {
      holdBoost(duration + 40);
    }
    onOpenChangeRef.current?.(shouldOpen);
  }, [actionWidth, applyOffsetToDom, holdBoost]);

  useEffect(() => {
    const el = contentRef.current;
    if (!el || !canSwipe) return;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        handleDragStart(e.touches[0].clientX, e.touches[0].clientY);
      }
    };
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 1) {
        handleDragMove(e.touches[0].clientX, e.touches[0].clientY, () => {
          if (e.cancelable) e.preventDefault();
        });
      }
    };
    const onTouchEnd = () => handleDragEnd();

    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onTouchEnd, { passive: true });

    return () => {
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [canSwipe, handleDragStart, handleDragMove, handleDragEnd]);

  const handleRowClick = () => {
    if (Date.now() - lastSwipeTimeRef.current < 350) {
      return;
    }
    if (currentOffsetRef.current < 0) {
      currentOffsetRef.current = 0;
      setSettledOffset(0);
      applyOffsetToDom(0, 220);
      onOpenChange?.(false);
    } else {
      onClick?.();
    }
  };

  const handleActionClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    triggerHaptic('medium');
    currentOffsetRef.current = 0;
    setSettledOffset(0);
    applyOffsetToDom(0, 200);
    onOpenChange?.(false);
    action?.onClick(e);
  };

  const actionTranslate = Math.max(0, actionWidth + settledOffset);
  const actionOpacity = settledOffset === 0 ? 0 : 1;

  return (
    <div
      {...rest}
      data-swipeable="true"
      className={cn('relative overflow-hidden bg-(--bg-surface)', containerClassName)}
    >
      {canSwipe && action && (
        <div
          ref={actionRef}
          aria-hidden={settledOffset === 0 ? true : undefined}
          className={cn(
            'absolute inset-y-0 right-0 z-0 flex items-center justify-center overflow-hidden select-none',
            action.className || 'bg-(--color-expense)',
            settledOffset === 0 && 'pointer-events-none opacity-0'
          )}
          style={{
            width: `${actionWidth}px`,
            transform: `translate3d(${actionTranslate}px, 0, 0)`,
            opacity: actionOpacity,
            transition: `transform ${settleMs}ms ${SPRING_OUT_EASE}, opacity 200ms ease`,
          }}
        >
          <button
            type="button"
            tabIndex={settledOffset === 0 ? -1 : 0}
            onClick={handleActionClick}
            title={action.title || action.label}
            className="flex size-full cursor-pointer flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-white active:opacity-85"
          >
            {action.icon}
            <span>{action.label}</span>
          </button>
          <IosHapticSwitchOverlay
            disabled={settledOffset === 0}
            onTrigger={handleActionClick}
          />
        </div>
      )}

      <div
        ref={contentRef}
        onClick={handleRowClick}
        onTransitionEnd={(e) => {
          if (e.propertyName === 'transform' && contentRef.current && !isDraggingRef.current) {
            contentRef.current.style.willChange = '';
          }
        }}
        onMouseDown={(e) => {
          if (e.button === 0) handleDragStart(e.clientX, e.clientY);
        }}
        onMouseMove={(e) => {
          if (isDraggingRef.current) handleDragMove(e.clientX, e.clientY, () => e.preventDefault());
        }}
        onMouseUp={handleDragEnd}
        onMouseLeave={handleDragEnd}
        style={{
          transform: `translate3d(${settledOffset}px, 0, 0)`,
          transition: `transform ${settleMs}ms ${SPRING_OUT_EASE}`,
        }}
        className={cn('relative z-10 bg-(--bg-surface) select-none', className)}
      >
        {children}
      </div>
    </div>
  );
};

export default SwipeableRow;
