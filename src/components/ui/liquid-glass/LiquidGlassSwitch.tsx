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
import { getSharedLiquidGlassHost } from './SharedLiquidGlassHost';
import type { PaperSwitchProps } from '../PaperSwitch';

const TRACK_W = 62;
const TRACK_H = 28;
const PAD_X = 16;
const PAD_Y = 14;
const REST_THUMB_HALF_W = 19;
const REST_THUMB_HALF_H = 12;
const THUMB_INSET = 2;

export const LiquidGlassSwitch: React.FC<PaperSwitchProps> = ({
  checked,
  onChange,
  disabled = false,
  animate = true,
  title,
  id,
  className,
  'aria-label': ariaLabel,
}) => {
  const isDark = useThemeStore((s) => s.isDark);
  const useIosOverlay = shouldUseIosSwitchOverlay();
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rafRef = useRef<number | null>(null);
  const lastTimeRef = useRef(0);
  const pointerIdRef = useRef<number | null>(null);
  const startXRef = useRef(0);
  const isDraggingRef = useRef(false);
  const pressTargetRef = useRef(0);
  const suppressClickRef = useRef(false);
  const dragSideRef = useRef(checked);
  const webglReadyRef = useRef(false);
  const [glActive, setGlActive] = useState(false);

  const isDarkRef = useRef(isDark);
  isDarkRef.current = isDark;
  const checkedRef = useRef(checked);
  checkedRef.current = checked;

  const springRef = useRef({
    progress: checked ? 1 : 0,
    progressV: 0,
    targetProgress: checked ? 1 : 0,
    trigger: 0,
    triggerV: 0,
    deform: 0,
    deformV: 0,
    flowSkew: 0,
    flowSkewV: 0,
  });

  const renderFrame = useCallback(() => {
    const targetCanvas = canvasRef.current;
    if (!targetCanvas) return false;
    const host = getSharedLiquidGlassHost();
    if (!host) return false;

    const dpr = Math.max(1.5, Math.min(window.devicePixelRatio || 1, 3));
    const dark = isDarkRef.current;
    const s = springRef.current;

    const prog = Math.max(-0.15, Math.min(1.15, s.progress));
    const colorT = Math.max(0, Math.min(1, prog));
    const trig = Math.max(0, Math.min(1, s.trigger));

    const offRgb: [number, number, number] = dark ? [0.22, 0.24, 0.29] : [0.84, 0.85, 0.88];
    const onRgb: [number, number, number] = dark ? [0.19, 0.82, 0.38] : [0.215, 0.775, 0.355];
    const trackColor: [number, number, number, number] = [
      offRgb[0] + (onRgb[0] - offRgb[0]) * colorT,
      offRgb[1] + (onRgb[1] - offRgb[1]) * colorT,
      offRgb[2] + (onRgb[2] - offRgb[2]) * colorT,
      1.0,
    ];
    const pageColor: [number, number, number] = dark
      ? [0.095, 0.102, 0.125]
      : [1.0, 1.0, 1.0];

    // Match iOS 26 SwiftUI Toggle active droplet: expands well beyond the 28px track height
    // (~39.5px tall, ~54px wide) and overhangs past the track ends for live rim refraction.
    const stretchX = s.deform >= 0 ? s.deform * 4.2 : s.deform * 2.4;
    const narrowY = s.deform >= 0 ? s.deform * 2.0 : s.deform * 1.4;
    const thumbHalfW = REST_THUMB_HALF_W + trig * 7.5 + stretchX;
    const thumbHalfH = Math.max(11.0, REST_THUMB_HALF_H + trig * 7.6 - narrowY);

    const minCx = PAD_X + THUMB_INSET + REST_THUMB_HALF_W;
    const maxCx = PAD_X + TRACK_W - THUMB_INSET - REST_THUMB_HALF_W;
    const edgeOutwardShift = (prog * 2 - 1) * 5.0 * trig;
    const thumbCx = minCx + (maxCx - minCx) * prog + edgeOutwardShift;

    return host.renderTo(targetCanvas, {
      mode: 'switch',
      canvasW: TRACK_W + PAD_X * 2,
      canvasH: TRACK_H + PAD_Y * 2,
      dpr,
      isDark: dark,
      trackCx: PAD_X + TRACK_W * 0.5,
      trackCy: PAD_Y + TRACK_H * 0.5,
      trackHalfW: TRACK_W * 0.5,
      trackHalfH: TRACK_H * 0.5,
      trackRadius: TRACK_H * 0.5,
      thumbCx,
      thumbCy: PAD_Y + TRACK_H * 0.5,
      thumbHalfW,
      thumbHalfH,
      thumbRadius: thumbHalfH,
      trigger: trig,
      deform: s.deform,
      flowSkew: s.flowSkew,
      velocityX: s.progressV * (maxCx - minCx),
      trackColor,
      pageColor,
      contentCanvas: null,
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

      const prevV = s.progressV;
      const resp = isDraggingRef.current ? 0.075 : 0.30;
      const damp = isDraggingRef.current ? 0.86 : 0.70;
      const [np, npv] = stepDampedSpring(s.progress, s.progressV, s.targetProgress, dt, resp, damp);
      const accel = (npv - prevV) / dt;
      s.progress = np;
      s.progressV = npv;

      const travel = Math.min(1.0, Math.abs(s.targetProgress - s.progress) * 2.2 + Math.abs(npv) * 0.25);
      const rawTrig = Math.min(1.0, Math.max(pressTargetRef.current, isDraggingRef.current ? 1.0 : travel));
      const speedNorm = Math.tanh(Math.abs(npv) / 4.5);
      const braking = Math.abs(npv) > 0.3 && accel * Math.sign(npv) < -6 ? 0.45 : 0;
      stepViscoelasticControl(s, {
        dt,
        rawTrigger: rawTrig,
        targetDeform: (speedNorm - braking) * s.trigger,
        targetSkew: Math.tanh(npv / 4.5) * s.trigger,
        triggerMax: 1.06,
        deformMin: -0.5,
        deformResp: 0.22,
        deformDamp: 0.45,
        skewResp: 0.18,
        skewDamp: 0.65,
      });

      renderFrame();

      const settled =
        !isDraggingRef.current &&
        pressTargetRef.current <= 0 &&
        Math.abs(s.progress - s.targetProgress) < 0.002 &&
        Math.abs(s.progressV) < 0.01 &&
        s.trigger < 0.004 &&
        Math.abs(s.deform) < 0.004;

      if (settled) {
        s.progress = s.targetProgress;
        s.progressV = 0;
        resetViscoelasticControl(s);
        renderFrame();
        return;
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
  }, [renderFrame]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (root && !webglReadyRef.current && root.closest('[data-subpage="true"], [role="dialog"]')) {
      return;
    }
    webglReadyRef.current = true;
    const ok = renderFrame();
    setGlActive(ok);
  }, [isDark, renderFrame]);

  useEffect(() => {
    if (isDraggingRef.current || !webglReadyRef.current) return;
    const nextTarget = checked ? 1 : 0;
    if (!animate) {
      stopLoop();
      const s = springRef.current;
      s.progress = nextTarget;
      s.targetProgress = nextTarget;
      s.progressV = 0;
      resetViscoelasticControl(s);
      renderFrame();
      return;
    }
    if (springRef.current.targetProgress !== nextTarget) {
      springRef.current.targetProgress = nextTarget;
      runLoop();
    } else {
      renderFrame();
    }
  }, [animate, checked, renderFrame, runLoop, stopLoop]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let deferTimer: number | null = null;
    if (!webglReadyRef.current && root.closest('[data-subpage="true"], [role="dialog"]')) {
      deferTimer = window.setTimeout(() => {
        deferTimer = null;
        webglReadyRef.current = true;
        const ok = renderFrame();
        setGlActive(ok);
      }, 290);
    }
    if (useIosOverlay) {
      return () => {
        if (deferTimer !== null) window.clearTimeout(deferTimer);
        stopLoop();
      };
    }
    const handleTouchStart = (e: TouchEvent) => {
      if (e.cancelable) {
        e.preventDefault();
      }
    };
    root.addEventListener('touchstart', handleTouchStart, { passive: false });
    return () => {
      if (deferTimer !== null) window.clearTimeout(deferTimer);
      root.removeEventListener('touchstart', handleTouchStart);
      stopLoop();
    };
  }, [renderFrame, stopLoop, useIosOverlay]);

  const handlePointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (disabled) return;
    pointerIdRef.current = e.pointerId;
    startXRef.current = e.clientX;
    isDraggingRef.current = false;
    suppressClickRef.current = false;
    dragSideRef.current = checkedRef.current;
    pressTargetRef.current = 1.0;
    if (!useIosOverlay) {
      safeSetPointerCapture(rootRef.current, e.pointerId);
    }
    runLoop();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (disabled || pointerIdRef.current !== e.pointerId) return;
    const dx = e.clientX - startXRef.current;
    if (!isDraggingRef.current && Math.abs(dx) > 4) {
      isDraggingRef.current = true;
      suppressClickRef.current = true;
      if (useIosOverlay) {
        safeSetPointerCapture(rootRef.current, e.pointerId);
      }
    }
    if (!isDraggingRef.current) return;
    const rect = rootRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const rawRatio = (e.clientX - rect.left - THUMB_INSET - REST_THUMB_HALF_W) / (TRACK_W - (THUMB_INSET + REST_THUMB_HALF_W) * 2);
    let bounded = rawRatio;
    if (rawRatio < 0) {
      bounded = rubberBand(rawRatio, 0.2, 0.5);
    } else if (rawRatio > 1) {
      bounded = 1 + rubberBand(rawRatio - 1, 0.2, 0.5);
    }
    springRef.current.targetProgress = bounded;
    const nextSide = bounded >= 0.5;
    if (nextSide !== dragSideRef.current) {
      dragSideRef.current = nextSide;
      triggerHaptic('tick');
    }
    runLoop();
  };

  const finishPointer = (e: React.PointerEvent<HTMLElement>, commit: boolean) => {
    if (pointerIdRef.current !== e.pointerId) return;
    safeReleasePointerCapture(rootRef.current, e.pointerId);
    const wasDrag = isDraggingRef.current;
    pointerIdRef.current = null;
    isDraggingRef.current = false;
    pressTargetRef.current = 0;

    if (commit) {
      const nextChecked = wasDrag ? springRef.current.targetProgress >= 0.5 : !checkedRef.current;
      springRef.current.targetProgress = nextChecked ? 1 : 0;
      if (nextChecked !== checkedRef.current) {
        suppressClickRef.current = true;
        if (!wasDrag) {
          triggerHaptic('tap');
        }
        onChange(nextChecked);
      }
    } else {
      springRef.current.targetProgress = checkedRef.current ? 1 : 0;
    }
    runLoop();
  };

  return (
    <div
      ref={rootRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishPointer(e, true)}
      onPointerCancel={(e) => finishPointer(e, false)}
      onContextMenu={(e) => e.preventDefault()}
      className={cn(
        'relative inline-flex h-7 w-[62px] shrink-0 items-center overflow-visible select-none',
        disabled && 'cursor-not-allowed opacity-40',
        className
      )}
      style={{
        touchAction: 'none',
        WebkitTouchCallout: 'none',
        WebkitUserSelect: 'none',
        userSelect: 'none',
      }}
    >
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        data-checked={checked ? 'true' : 'false'}
        aria-label={ariaLabel}
        title={title || ariaLabel}
        disabled={disabled}
        onClick={() => {
          if (suppressClickRef.current) {
            suppressClickRef.current = false;
            return;
          }
          if (!disabled) {
            triggerHaptic('tap');
            onChange(!checked);
          }
        }}
        className={cn(
          'relative inline-flex size-full cursor-pointer items-center overflow-visible rounded-full border-0 bg-transparent select-none',
          !glActive && 'liquid-switch border',
          !glActive && (checked ? 'border-(--color-income) bg-(--color-income)' : 'border-(--rule-hairline) bg-(--paper-sunken)'),
          disabled && 'cursor-not-allowed'
        )}
      >
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className={cn(
            'pointer-events-none absolute -inset-x-4 -inset-y-[14px] z-10 h-14 w-[94px]',
            !glActive && 'hidden'
          )}
        />
        {!glActive && (
          <span
            data-checked={checked ? 'true' : 'false'}
            className={cn(
              'liquid-switch-thumb pointer-events-none absolute top-1/2 block size-3.5 -translate-y-1/2 rounded-full bg-(--paper-sheet) shadow-2xs',
              animate && 'transition-all duration-200'
            )}
          />
        )}
      </button>
      <IosHapticSwitchOverlay disabled={disabled} className="z-20 touch-none" />
    </div>
  );
};
