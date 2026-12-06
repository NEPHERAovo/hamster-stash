import { describe, it, expect } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useLiquidSpring } from '../../src/components/ui/liquid-glass/useLiquidSpring';

describe('useLiquidSpring', () => {
  it('initializes dropletX to targetX on first step', () => {
    const { result } = renderHook(() => useLiquidSpring());
    const state = result.current.step(0.016, 50, false, 0, 80, 58);

    expect(state.dropletX).toBe(50);
    expect(state.dropletVelX).toBe(0);
    expect(state.pressAmount).toBe(0);
    expect(state.dropHalfH).toBeGreaterThan(0);
    expect(state.dropHalfW).toBeGreaterThan(0);
  });

  it('smoothly steps toward targetX and settles within reasonable frames', () => {
    const { result } = renderHook(() => useLiquidSpring());

    act(() => {
      result.current.step(0.016, 0, false, 0, 80, 58);
    });

    const targetX = 120;
    const dt = 0.016;
    let finalState = result.current.step(dt, targetX, false, 0, 80, 58);

    for (let i = 0; i < 85; i++) {
      act(() => {
        finalState = result.current.step(dt, targetX, false, 0, 80, 58);
      });
    }

    expect(Math.abs(finalState.dropletX - targetX)).toBeLessThan(1.0);
    expect(Math.abs(finalState.dropletVelX)).toBeLessThan(5.0);
  });

  it('allows dragging override via setDragPosition', () => {
    const { result } = renderHook(() => useLiquidSpring());

    act(() => {
      result.current.step(0.016, 50, false, 0, 80, 58);
      result.current.setDragPosition(150);
    });

    const state = result.current.step(0.016, 200, true, 0, 80, 58);
    expect(state.dropletX).toBe(150);
    expect(state.dropletVelX).toBe(0);
  });

  it('increases and decreases pressAmount based on pressTarget', () => {
    const { result } = renderHook(() => useLiquidSpring());

    let state = result.current.step(0.016, 50, false, 1.0, 80, 58);
    for (let i = 0; i < 5; i++) {
      act(() => {
        state = result.current.step(0.016, 50, false, 1.0, 80, 58);
      });
    }
    expect(state.pressAmount).toBeGreaterThan(0.5);

    for (let i = 0; i < 15; i++) {
      act(() => {
        state = result.current.step(0.016, 50, false, 0.0, 80, 58);
      });
    }
    expect(state.pressAmount).toBeLessThan(0.1);
  });

  it('resets target position via resetTarget', () => {
    const { result } = renderHook(() => useLiquidSpring());

    act(() => {
      result.current.step(0.016, 50, false, 0, 80, 58);
      result.current.resetTarget(200);
    });

    const state = result.current.step(0.016, 200, false, 0, 80, 58);
    expect(state.dropletX).toBe(200);
    expect(state.dropletVelX).toBe(0);
  });

  it('elongates horizontally and gently narrows vertically during fast drag without over-squashing', () => {
    const { result } = renderHook(() => useLiquidSpring());

    act(() => {
      result.current.step(0.016, 60, false, 1.0, 90, 58);
    });

    let pressedRest = result.current.step(0.016, 60, false, 1.0, 90, 58);
    for (let i = 0; i < 16; i++) {
      act(() => {
        pressedRest = result.current.step(0.016, 60, false, 1.0, 90, 58);
      });
    }

    let fastDrag = pressedRest;
    for (let i = 1; i <= 6; i++) {
      act(() => {
        result.current.setDragPosition(60 + i * 24, 1400);
        fastDrag = result.current.step(0.016, 200, true, 1.0, 90, 58);
      });
    }

    expect(fastDrag.dropletVelX).toBeGreaterThan(500);
    expect(fastDrag.dropHalfW).toBeGreaterThan(pressedRest.dropHalfW + 3);
    expect(fastDrag.dropHalfH).toBeLessThan(pressedRest.dropHalfH);
    expect(fastDrag.dropHalfH).toBeGreaterThanOrEqual(21);
  });

  it('triggers whole-dock expansion and tap-switch stretch/narrow/rebound followed by clean settling', () => {
    const { result } = renderHook(() => useLiquidSpring());

    act(() => {
      result.current.step(0.016, 60, false, 0, 110, 58);
    });

    let peakDeform = 0;
    let peakSkew = 0;
    let peakExpand = 0;
    let minDeform = 0;
    let minGlideHalfH = 999;
    let latest = result.current.step(0.016, 280, false, 1.0, 110, 58);

    for (let i = 0; i < 105; i++) {
      const press = i < 4 ? 1.0 : 0.0;
      act(() => {
        latest = result.current.step(0.016, 280, false, press, 110, 58);
      });
      peakDeform = Math.max(peakDeform, latest.deform);
      minDeform = Math.min(minDeform, latest.deform);
      peakSkew = Math.max(peakSkew, latest.flowSkew);
      peakExpand = Math.max(peakExpand, latest.dockExpand);
      if (i > 4 && i < 24) {
        minGlideHalfH = Math.min(minGlideHalfH, latest.dropHalfH);
      }
    }

    expect(peakExpand).toBeGreaterThan(0.5);
    expect(peakDeform).toBeGreaterThan(0.55);
    expect(peakSkew).toBeGreaterThan(0.45);
    expect(minGlideHalfH).toBeLessThan(27);
    expect(minDeform).toBeLessThan(-0.15);
    expect(Math.abs(latest.dropletX - 280)).toBeLessThan(1.0);
  });
});
