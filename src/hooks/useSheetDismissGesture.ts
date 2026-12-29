import { useCallback, useEffect, useRef, useState } from 'react';
import { useCloseWatcher } from './useCloseWatcher';
import {
  SHEET_SPRING_EASE,
  VelocityTracker,
  computeSettleDuration,
  rubberBand,
  shouldDismissGesture,
} from '../utils/gesturePhysics';
import { acquireRefreshBoost } from '../utils/refreshBoost';

let bodyScrollLockCount = 0;
let lockedBodyInlineOverflow = false;

function acquireBodyScrollLock(): void {
  bodyScrollLockCount++;
  if (bodyScrollLockCount === 1 && typeof document !== 'undefined' && document.body) {
    const computedOverflow =
      typeof window !== 'undefined' && typeof window.getComputedStyle === 'function'
        ? window.getComputedStyle(document.body).overflow
        : '';
    if (computedOverflow !== 'hidden') {
      document.body.style.overflow = 'hidden';
      lockedBodyInlineOverflow = true;
    }
  }
}

function releaseBodyScrollLock(): void {
  if (bodyScrollLockCount <= 0) return;
  bodyScrollLockCount--;
  if (bodyScrollLockCount === 0 && lockedBodyInlineOverflow && typeof document !== 'undefined' && document.body) {
    document.body.style.overflow = '';
    lockedBodyInlineOverflow = false;
  }
}

export interface UseSheetDismissGestureOptions {
  isOpen: boolean;
  onClose: () => void;
  maxThreshold?: number;
  lockBodyScroll?: boolean;
  respectNoDragAttribute?: boolean;
  onAfterClose?: () => void;
}

export function useSheetDismissGesture({
  isOpen,
  onClose,
  maxThreshold = 100,
  lockBodyScroll = false,
  respectNoDragAttribute = true,
  onAfterClose,
}: UseSheetDismissGestureOptions) {
  const [shouldRender, setShouldRender] = useState(isOpen);

  const backdropRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const isClosingRef = useRef(false);
  const dragYRef = useRef(0);
  const pendingYRef = useRef(0);
  const dragRafRef = useRef<number | null>(null);
  const cachedHeightRef = useRef(500);
  const activeSheetAnimRef = useRef<Animation | null>(null);
  const activeBackdropAnimRef = useRef<Animation | null>(null);
  const velocityRef = useRef(new VelocityTracker(100));
  const closeTimerRef = useRef<number | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const releaseBoostRef = useRef<(() => void) | null>(null);
  const boostTimerRef = useRef<number | null>(null);
  const hasBodyScrollLockRef = useRef(false);
  const onCloseRef = useRef(onClose);
  const onAfterCloseRef = useRef(onAfterClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    onAfterCloseRef.current = onAfterClose;
  }, [onAfterClose]);

  if (isOpen && !shouldRender) {
    setShouldRender(true);
  }

  const releaseBoost = useCallback(() => {
    if (boostTimerRef.current !== null) {
      window.clearTimeout(boostTimerRef.current);
      boostTimerRef.current = null;
    }
    releaseBoostRef.current?.();
    releaseBoostRef.current = null;
  }, []);

  const holdBoostFor = useCallback(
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

  const cancelActiveAnims = useCallback(() => {
    activeSheetAnimRef.current?.cancel();
    activeSheetAnimRef.current = null;
    activeBackdropAnimRef.current?.cancel();
    activeBackdropAnimRef.current = null;
  }, []);

  const cancelDragRaf = useCallback(() => {
    if (dragRafRef.current !== null) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
  }, []);

  const clearPendingCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const clearPendingSettleTimer = useCallback(() => {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
  }, []);

  const scheduleRestingTransformClear = useCallback(
    (el: HTMLElement, delayMs: number, anim?: Animation | null) => {
      clearPendingSettleTimer();
      let settled = false;
      const finalize = () => {
        if (settled) return;
        settled = true;
        clearPendingSettleTimer();
        if (isClosingRef.current) return;
        cancelActiveAnims();
        el.style.transition = '';
        // Explicit 'none' overrides .transaction-sheet's initial translate3d(0, 100%, 0) while
        // still dropping the GPU transform layer that breaks iOS WebKit caret positioning.
        el.style.transform = 'none';
        el.style.willChange = '';
      };

      if (anim?.finished) {
        void anim.finished.then(finalize, () => void 0);
      }
      settleTimerRef.current = window.setTimeout(finalize, delayMs);
    },
    [clearPendingSettleTimer, cancelActiveAnims]
  );

  const unlockScrollIfHeld = useCallback(() => {
    if (hasBodyScrollLockRef.current) {
      hasBodyScrollLockRef.current = false;
      releaseBodyScrollLock();
    }
  }, []);

  const applyDragTransform = useCallback((rawY: number) => {
    const el = sheetRef.current;
    if (!el || isClosingRef.current) return;
    const clampedY = Math.max(0, rawY);
    dragYRef.current = clampedY;
    el.style.transform = `translate3d(0, ${clampedY}px, 0)`;
    const bd = backdropRef.current;
    if (bd) {
      const height = Math.max(200, cachedHeightRef.current);
      const progress = Math.max(0, Math.min(1, 1 - clampedY / (height * 1.2)));
      bd.style.opacity = String(progress);
    }
  }, []);

  const closeWithAnimation = useCallback(
    (duration = 240, notifyOnClose = true) => {
      if (isClosingRef.current) return;
      isClosingRef.current = true;
      cancelDragRaf();
      cancelActiveAnims();
      clearPendingCloseTimer();
      clearPendingSettleTimer();
      holdBoostFor(duration + 40);

      const el = sheetRef.current;
      const bd = backdropRef.current;
      const startY = Math.max(0, dragYRef.current);
      if (el) {
        el.style.willChange = 'transform';
        if (typeof el.animate === 'function') {
          el.style.transition = 'none';
          activeSheetAnimRef.current = el.animate(
            [
              { transform: `translate3d(0, ${startY}px, 0)` },
              { transform: 'translate3d(0, 100%, 0)' },
            ],
            { duration, easing: SHEET_SPRING_EASE, fill: 'forwards' }
          );
        } else {
          el.style.transition = `transform ${duration}ms ${SHEET_SPRING_EASE}`;
          el.style.transform = 'translate3d(0, 100%, 0)';
        }
      }
      if (bd) {
        const startOpacity = bd.style.opacity === '' ? 1 : Number(bd.style.opacity) || 0;
        bd.style.pointerEvents = 'none';
        if (typeof bd.animate === 'function') {
          bd.style.transition = 'none';
          activeBackdropAnimRef.current = bd.animate(
            [{ opacity: startOpacity }, { opacity: 0 }],
            { duration, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'forwards' }
          );
        } else {
          bd.style.transition = `opacity ${duration}ms cubic-bezier(0.16, 1, 0.3, 1)`;
          bd.style.opacity = '0';
        }
      }

      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        cancelActiveAnims();
        if (lockBodyScroll) {
          unlockScrollIfHeld();
        }
        if (notifyOnClose) {
          onCloseRef.current();
        }
        onAfterCloseRef.current?.();
        setShouldRender(false);
        isClosingRef.current = false;
        dragYRef.current = 0;
        pendingYRef.current = 0;
        releaseBoost();
      }, duration);
    },
    [
      cancelDragRaf,
      cancelActiveAnims,
      clearPendingCloseTimer,
      clearPendingSettleTimer,
      holdBoostFor,
      releaseBoost,
      lockBodyScroll,
      unlockScrollIfHeld,
    ]
  );

  useEffect(() => {
    if (isOpen && lockBodyScroll) {
      if (!hasBodyScrollLockRef.current) {
        hasBodyScrollLockRef.current = true;
        acquireBodyScrollLock();
      }
    } else if (!isOpen && shouldRender && !isClosingRef.current) {
      closeWithAnimation(240, false);
    }
  }, [isOpen, shouldRender, lockBodyScroll, closeWithAnimation]);

  useEffect(() => {
    if (!shouldRender || !isOpen) return;
    clearPendingCloseTimer();
    clearPendingSettleTimer();
    cancelActiveAnims();

    const el = sheetRef.current;
    const bd = backdropRef.current;
    if (!el) return;

    isClosingRef.current = false;
    el.style.willChange = 'transform';
    el.style.transition = 'none';
    holdBoostFor(320);

    if (typeof el.animate === 'function') {
      activeSheetAnimRef.current = el.animate(
        [
          { transform: 'translate3d(0, 100%, 0)' },
          { transform: 'translate3d(0, 0, 0)' },
        ],
        { duration: 280, easing: SHEET_SPRING_EASE, fill: 'forwards' }
      );
      if (bd) {
        bd.style.transition = 'none';
        bd.style.pointerEvents = 'auto';
        bd.style.opacity = '1';
        activeBackdropAnimRef.current = bd.animate(
          [{ opacity: 0 }, { opacity: 1 }],
          { duration: 200, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'forwards' }
        );
      }
      scheduleRestingTransformClear(el, 320, activeSheetAnimRef.current);
      return () => {
        clearPendingSettleTimer();
      };
    }

    el.style.transform = 'translate3d(0, 0, 0)';
    if (bd) {
      bd.style.transition = 'none';
      bd.style.opacity = '1';
      bd.style.pointerEvents = 'auto';
    }
    scheduleRestingTransformClear(el, 300);
    return () => {
      clearPendingSettleTimer();
    };
  }, [
    shouldRender,
    isOpen,
    clearPendingCloseTimer,
    clearPendingSettleTimer,
    cancelActiveAnims,
    scheduleRestingTransformClear,
    holdBoostFor,
  ]);

  useEffect(() => {
    return () => {
      cancelDragRaf();
      cancelActiveAnims();
      clearPendingCloseTimer();
      clearPendingSettleTimer();
      releaseBoost();
      unlockScrollIfHeld();
    };
  }, [
    cancelDragRaf,
    cancelActiveAnims,
    clearPendingCloseTimer,
    clearPendingSettleTimer,
    releaseBoost,
    unlockScrollIfHeld,
  ]);

  useCloseWatcher({
    isOpen: shouldRender && isOpen && !isClosingRef.current,
    onClose: () => closeWithAnimation(240),
  });

  useEffect(() => {
    const el = sheetRef.current;
    if (!el || !shouldRender || !isOpen) return;

    let tracking = false;
    let dragging = false;
    let startX = 0;
    let startY = 0;

    const scheduleFrame = (nextY: number) => {
      pendingYRef.current = nextY;
      if (dragRafRef.current === null) {
        dragRafRef.current = requestAnimationFrame(() => {
          dragRafRef.current = null;
          applyDragTransform(pendingYRef.current);
        });
      }
    };

    const isInsideScrollable = (target: EventTarget | null): boolean => {
      let node = target as HTMLElement | null;
      while (node && node !== el) {
        if (respectNoDragAttribute && node.dataset?.sheetNoDrag === 'true') return true;
        if (node.scrollHeight > node.clientHeight + 1) {
          const style = window.getComputedStyle(node);
          if (
            (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
            node.scrollTop > 0
          ) {
            return true;
          }
        }
        node = node.parentElement;
      }
      return false;
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (isClosingRef.current || e.touches.length !== 1) return;
      if (isInsideScrollable(e.target)) return;
      const touch = e.touches[0];
      cachedHeightRef.current = Math.max(200, el.getBoundingClientRect().height);
      startX = touch.clientX;
      startY = touch.clientY;
      tracking = true;
      dragging = false;
      dragYRef.current = 0;
      pendingYRef.current = 0;
      velocityRef.current.reset(0, performance.now());
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!tracking || e.touches.length !== 1 || isClosingRef.current) return;
      const touch = e.touches[0];
      const deltaX = touch.clientX - startX;
      const deltaY = touch.clientY - startY;

      if (!dragging) {
        if (Math.abs(deltaX) > Math.abs(deltaY) && Math.abs(deltaX) > 8) {
          tracking = false;
          return;
        }
        if (deltaY > 8) {
          dragging = true;
          clearPendingSettleTimer();
          cancelActiveAnims();
          el.style.willChange = 'transform';
          el.style.transition = 'none';
          if (backdropRef.current) backdropRef.current.style.transition = 'none';
          holdBoostFor();
        }
      }

      if (dragging) {
        if (e.cancelable) {
          e.preventDefault();
        }
        const mappedY = deltaY >= 0 ? deltaY : rubberBand(deltaY, 72, 0.25);
        velocityRef.current.push(mappedY, performance.now());
        scheduleFrame(mappedY);
      }
    };

    const resetPosition = (duration: number) => {
      holdBoostFor(duration + 40);
      const startDragY = Math.max(0, dragYRef.current);
      if (typeof el.animate === 'function') {
        el.style.transition = 'none';
        activeSheetAnimRef.current = el.animate(
          [
            { transform: `translate3d(0, ${startDragY}px, 0)` },
            { transform: 'translate3d(0, 0, 0)' },
          ],
          { duration, easing: SHEET_SPRING_EASE, fill: 'forwards' }
        );
      } else {
        el.style.transition = `transform ${duration}ms ${SHEET_SPRING_EASE}`;
        el.style.transform = 'translate3d(0, 0, 0)';
      }
      scheduleRestingTransformClear(el, duration + 60, activeSheetAnimRef.current);
      const bd = backdropRef.current;
      if (bd) {
        const startOpacity = bd.style.opacity === '' ? 1 : Number(bd.style.opacity) || 0;
        if (typeof bd.animate === 'function') {
          bd.style.transition = 'none';
          activeBackdropAnimRef.current = bd.animate(
            [{ opacity: startOpacity }, { opacity: 1 }],
            { duration, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'forwards' }
          );
        } else {
          bd.style.transition = `opacity ${duration}ms cubic-bezier(0.16, 1, 0.3, 1)`;
          bd.style.opacity = '1';
        }
      }
      dragYRef.current = 0;
      pendingYRef.current = 0;
    };

    const handleTouchEnd = () => {
      if (!tracking) return;
      tracking = false;
      if (!dragging || isClosingRef.current) return;
      dragging = false;

      cancelDragRaf();
      applyDragTransform(pendingYRef.current);
      const height = Math.max(200, cachedHeightRef.current);
      const vy = velocityRef.current.getVelocity(performance.now());
      const dist = dragYRef.current;

      if (shouldDismissGesture(dist, vy, Math.min(maxThreshold, height * 0.22), 0.45)) {
        const duration = computeSettleDuration(height - dist, vy, 180, 280);
        closeWithAnimation(duration);
      } else {
        const duration = computeSettleDuration(dist, vy, 200, 300);
        resetPosition(duration);
      }
    };

    const handleTouchCancel = () => {
      if (!tracking) return;
      tracking = false;
      if (!dragging || isClosingRef.current) return;
      dragging = false;

      cancelDragRaf();
      resetPosition(240);
    };

    el.addEventListener('touchstart', handleTouchStart, { passive: true });
    el.addEventListener('touchmove', handleTouchMove, { passive: false });
    el.addEventListener('touchend', handleTouchEnd, { passive: true });
    el.addEventListener('touchcancel', handleTouchCancel, { passive: true });

    return () => {
      cancelDragRaf();
      el.removeEventListener('touchstart', handleTouchStart);
      el.removeEventListener('touchmove', handleTouchMove);
      el.removeEventListener('touchend', handleTouchEnd);
      el.removeEventListener('touchcancel', handleTouchCancel);
    };
  }, [
    shouldRender,
    isOpen,
    closeWithAnimation,
    maxThreshold,
    respectNoDragAttribute,
    clearPendingSettleTimer,
    scheduleRestingTransformClear,
    cancelActiveAnims,
    cancelDragRaf,
    applyDragTransform,
    holdBoostFor,
  ]);

  return {
    shouldRender,
    backdropRef,
    sheetRef,
    isClosingRef,
    closeWithAnimation,
  };
}
