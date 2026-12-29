import { useCallback, useEffect, useRef, useState } from 'react';
import { useCloseWatcher } from './useCloseWatcher';
import {
  SPRING_OUT_EASE,
  VelocityTracker,
  computeSettleDuration,
  rubberBand,
  shouldDismissGesture,
} from '../utils/gesturePhysics';
import { acquireRefreshBoost } from '../utils/refreshBoost';

export interface UseEdgeSwipeGestureOptions {
  isOpen: boolean;
  onClose: () => void;
  edgeThreshold?: number;
  dismissThreshold?: number;
}

export function useEdgeSwipeGesture({
  isOpen,
  onClose,
  edgeThreshold = 36,
  dismissThreshold = 80,
}: UseEdgeSwipeGestureOptions) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const shadowRef = useRef<HTMLDivElement | null>(null);
  const [shouldRender, setShouldRender] = useState(isOpen);
  const isClosingRef = useRef(false);
  const isTrackingRef = useRef(false);
  const isSwipingRef = useRef(false);
  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const cachedWidthRef = useRef(1);
  const currentXRef = useRef(0);
  const pendingXRef = useRef(0);
  const dragRafRef = useRef<number | null>(null);
  const velocityRef = useRef(new VelocityTracker(100));
  const closeTimerRef = useRef<number | null>(null);
  const releaseBoostRef = useRef<(() => void) | null>(null);
  const boostTimerRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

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

  const clearPendingCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const cancelDragRaf = useCallback(() => {
    if (dragRafRef.current !== null) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = null;
    }
  }, []);

  const applyFrameTransform = useCallback((rawX: number) => {
    const el = containerRef.current;
    if (!el || isClosingRef.current) return;
    const clampedX = Math.max(0, rawX);
    currentXRef.current = clampedX;
    const width = Math.max(1, cachedWidthRef.current);
    const progress = Math.max(0, Math.min(1, clampedX / width));
    el.style.transform = `translate3d(${clampedX}px, 0, 0)`;
    if (shadowRef.current) {
      shadowRef.current.style.opacity = String(Math.max(0, 1 - progress * 0.85));
    }
  }, []);

  const slideOut = useCallback(
    (duration = 240, notifyOnClose = true) => {
      const el = containerRef.current;
      if (isClosingRef.current) return;
      if (!el) {
        if (notifyOnClose) {
          onCloseRef.current();
        }
        setShouldRender(false);
        return;
      }
      isClosingRef.current = true;
      cancelDragRaf();
      clearPendingCloseTimer();
      holdBoostFor(duration + 40);
      el.style.willChange = 'transform';
      el.classList.remove('subpage-slide-in');
      el.style.transition = `transform ${duration}ms ${SPRING_OUT_EASE}`;
      el.style.transform = 'translate3d(100%, 0, 0)';
      if (shadowRef.current) {
        shadowRef.current.style.transition = `opacity ${duration}ms ease`;
        shadowRef.current.style.opacity = '0';
      }
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        if (notifyOnClose) {
          onCloseRef.current();
        }
        setShouldRender(false);
        isClosingRef.current = false;
        currentXRef.current = 0;
        releaseBoost();
      }, duration);
    },
    [cancelDragRaf, clearPendingCloseTimer, holdBoostFor, releaseBoost]
  );

  const requestClose = useCallback(() => {
    slideOut(240, true);
  }, [slideOut]);

  useCloseWatcher({
    isOpen: shouldRender && isOpen && !isClosingRef.current,
    onClose: requestClose,
  });

  useEffect(() => {
    if (isOpen) {
      clearPendingCloseTimer();
      isClosingRef.current = false;
      holdBoostFor(320);
      return;
    }
    if (shouldRender && !isClosingRef.current) {
      slideOut(240, false);
    }
  }, [isOpen, shouldRender, slideOut, clearPendingCloseTimer, holdBoostFor]);

  useEffect(() => {
    return () => {
      cancelDragRaf();
      clearPendingCloseTimer();
      releaseBoost();
    };
  }, [cancelDragRaf, clearPendingCloseTimer, releaseBoost]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !shouldRender) return;

    const getCurrentTranslateX = (): number => {
      const transform = window.getComputedStyle(el).transform;
      if (!transform || transform === 'none') return 0;
      const matrixMatch = transform.match(/matrix.*\((.+)\)/);
      if (matrixMatch && matrixMatch[1]) {
        const parts = matrixMatch[1].split(',').map((p) => parseFloat(p.trim()));
        if (parts.length === 6 && Number.isFinite(parts[4])) return parts[4];
        if (parts.length === 16 && Number.isFinite(parts[12])) return parts[12];
      }
      return 0;
    };

    const scheduleFrame = (nextX: number) => {
      pendingXRef.current = nextX;
      if (dragRafRef.current === null) {
        dragRafRef.current = requestAnimationFrame(() => {
          dragRafRef.current = null;
          applyFrameTransform(pendingXRef.current);
        });
      }
    };

    const resetToOpen = (duration: number) => {
      holdBoostFor(duration + 40);
      el.style.willChange = 'transform';
      el.style.transition = `transform ${duration}ms ${SPRING_OUT_EASE}`;
      el.style.transform = 'translate3d(0, 0, 0)';
      if (shadowRef.current) {
        shadowRef.current.style.transition = `opacity ${duration}ms ease`;
        shadowRef.current.style.opacity = '1';
      }
      currentXRef.current = 0;
      pendingXRef.current = 0;
      window.setTimeout(() => {
        if (!isClosingRef.current && !isSwipingRef.current && containerRef.current === el) {
          el.style.transition = '';
          el.style.transform = 'none';
          el.style.willChange = '';
        }
      }, duration + 40);
    };

    const handleTouchStart = (e: TouchEvent) => {
      if (isClosingRef.current || e.touches.length !== 1) return;
      const touch = e.touches[0];
      const rect = el.getBoundingClientRect();
      const relativeX = touch.clientX - rect.left;

      if (relativeX <= edgeThreshold) {
        cachedWidthRef.current = Math.max(1, rect.width);
        const currentX = getCurrentTranslateX();
        if (el.classList.contains('subpage-slide-in')) {
          el.classList.remove('subpage-slide-in');
        }
        el.style.willChange = 'transform';
        el.style.transition = 'none';
        el.style.transform = `translate3d(${currentX}px, 0, 0)`;
        if (shadowRef.current) {
          shadowRef.current.style.transition = 'none';
        }
        currentXRef.current = currentX;
        pendingXRef.current = currentX;
        startXRef.current = touch.clientX - currentX;
        startYRef.current = touch.clientY;
        velocityRef.current.reset(currentX, performance.now());
        isTrackingRef.current = true;
        isSwipingRef.current = currentX > 0;
        if (currentX > 0) {
          holdBoostFor();
        }
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!isTrackingRef.current || e.touches.length !== 1 || isClosingRef.current) return;
      const touch = e.touches[0];
      const deltaX = touch.clientX - startXRef.current;
      const deltaY = touch.clientY - startYRef.current;

      if (!isSwipingRef.current) {
        if (Math.abs(deltaY) > Math.abs(deltaX) && Math.abs(deltaY) > 6) {
          isTrackingRef.current = false;
          return;
        }
        if (deltaX > 6) {
          isSwipingRef.current = true;
          el.style.transition = 'none';
          if (shadowRef.current) {
            shadowRef.current.style.transition = 'none';
          }
          holdBoostFor();
        }
      }

      if (isSwipingRef.current) {
        if (e.cancelable) {
          e.preventDefault();
        }
        const mappedX = deltaX >= 0 ? deltaX : rubberBand(deltaX, 60, 0.22);
        velocityRef.current.push(mappedX, performance.now());
        scheduleFrame(mappedX);
      }
    };

    const handleTouchEnd = () => {
      if (!isTrackingRef.current) return;
      isTrackingRef.current = false;
      if (!isSwipingRef.current || isClosingRef.current) return;
      isSwipingRef.current = false;

      cancelDragRaf();
      applyFrameTransform(pendingXRef.current);
      const width = Math.max(1, cachedWidthRef.current);
      const velocity = velocityRef.current.getVelocity(performance.now());
      const dist = currentXRef.current;

      if (shouldDismissGesture(dist, velocity, Math.max(dismissThreshold, width * 0.25), 0.38)) {
        const duration = computeSettleDuration(width - dist, velocity, 180, 280);
        slideOut(duration, true);
      } else {
        const duration = computeSettleDuration(dist, velocity, 180, 280);
        resetToOpen(duration);
      }
    };

    const handleTouchCancel = () => {
      if (!isTrackingRef.current) return;
      isTrackingRef.current = false;
      if (isClosingRef.current) return;
      isSwipingRef.current = false;
      cancelDragRaf();
      resetToOpen(240);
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
  }, [shouldRender, edgeThreshold, dismissThreshold, slideOut, cancelDragRaf, applyFrameTransform, holdBoostFor]);

  return {
    containerRef,
    shadowRef,
    shouldRender,
    requestClose,
  };
}
