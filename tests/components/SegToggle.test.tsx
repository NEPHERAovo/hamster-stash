import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { SegToggle } from '../../src/components/ui/SegToggle';
import { useThemeStore } from '../../src/stores/useThemeStore';
import * as sharedHostModule from '../../src/components/ui/liquid-glass/SharedLiquidGlassHost';
import type { LiquidControlFrame } from '../../src/components/ui/liquid-glass/SharedLiquidGlassHost';

describe('SegToggle Component', () => {
  afterEach(() => {
    useThemeStore.setState({ uiStyle: 'paper' });
    vi.restoreAllMocks();
  });

  it('renders all options and handles selection change', () => {
    const handleChange = vi.fn();
    render(
      <SegToggle
        options={[
          { value: 'using', label: '在用 (1)' },
          { value: 'sold', label: '已出 (1)' },
          { value: 'all', label: '全部 (2)' },
        ]}
        value="using"
        onChange={handleChange}
      />
    );

    const usingBtn = screen.getByRole('button', { name: '在用 (1)' });
    const soldBtn = screen.getByRole('button', { name: '已出 (1)' });

    expect(usingBtn.className).toContain('bg-(--toggle-active-bg)');
    expect(usingBtn.className).toContain('font-medium');
    expect(usingBtn.className).toContain('tabular-nums');
    expect(soldBtn.className).toContain('font-medium');
    expect(soldBtn.className).toContain('tabular-nums');
    expect(usingBtn.className).not.toContain('font-semibold');

    fireEvent.click(soldBtn);
    expect(handleChange).toHaveBeenCalledWith('sold');
  });

  it('renders optional count without parentheses using compact typography and distinct ink tone', () => {
    const handleChange = vi.fn();
    render(
      <SegToggle
        options={[
          { value: 'using', label: '在用', count: 12 },
          { value: 'sold', label: '已出', count: 105 },
          { value: 'all', label: '全部', count: 117 },
        ]}
        value="using"
        onChange={handleChange}
        size="xs"
      />
    );

    expect(screen.queryByText(/\(|\)|（|）/)).toBeNull();

    const activeBtn = screen.getByRole('button', { name: /在用/ });
    const inactiveBtn = screen.getByRole('button', { name: /已出/ });
    expect(activeBtn.className).toContain('px-1.5');

    const activeCount = screen.getByText('12');
    const inactiveCount = screen.getByText('105');

    expect(activeCount.className).toContain('text-[10px]');
    expect(activeCount.className).toContain('opacity-65');
    expect(inactiveCount.className).toContain('text-[10px]');
    expect(inactiveCount.className).toContain('opacity-70');

    fireEvent.click(inactiveBtn);
    expect(handleChange).toHaveBeenCalledWith('sold');
  });

  it('immediately glides the modern liquid glass lens toward another pressed segment on pointerDown', () => {
    useThemeStore.setState({ uiStyle: 'modern' });

    const renderedFrames: LiquidControlFrame[] = [];
    const mockHost = {
      isAvailable: () => true,
      renderTo: vi.fn((_canvas: HTMLCanvasElement, frame: LiquidControlFrame) => {
        renderedFrames.push(frame);
        return true;
      }),
    };
    vi.spyOn(sharedHostModule, 'getSharedLiquidGlassHost').mockReturnValue(
      mockHost as unknown as ReturnType<typeof sharedHostModule.getSharedLiquidGlassHost>
    );

    const rafQueue: FrameRequestCallback[] = [];
    let nowMs = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);

    const handleChange = vi.fn();
    const { container } = render(
      <SegToggle
        options={[
          { value: 'week', label: '周' },
          { value: 'month', label: '月' },
          { value: 'year', label: '年' },
        ]}
        value="week"
        onChange={handleChange}
      />
    );

    const track = container.firstElementChild as HTMLDivElement;
    const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('[data-seg-btn="true"]'));
    expect(buttons).toHaveLength(3);

    Object.defineProperty(track, 'offsetWidth', { configurable: true, value: 300 });
    Object.defineProperty(track, 'offsetHeight', { configurable: true, value: 36 });
    track.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 300, height: 36, right: 300, bottom: 36, x: 0, y: 0, toJSON: () => ({}) });

    buttons.forEach((btn, idx) => {
      Object.defineProperty(btn, 'offsetLeft', { configurable: true, value: 4 + idx * 96 });
      Object.defineProperty(btn, 'offsetWidth', { configurable: true, value: 96 });
    });

    // Trigger initial measurement via pointerUp/cancel or prop rerender
    fireEvent.pointerDown(track, { pointerId: 1, clientX: 50 });
    fireEvent.pointerCancel(track, { pointerId: 1, clientX: 50 });

    // Drain to settle on index 0 ('week', center = PAD_X(10) + 4 + 48 = 62)
    for (let i = 0; i < 60 && rafQueue.length > 0; i++) {
      const cb = rafQueue.shift();
      nowMs += 16;
      act(() => {
        cb?.(nowMs);
      });
    }
    const restingCx = renderedFrames[renderedFrames.length - 1]?.thumbCx ?? 0;

    // Now press down on segment 2 ('year', center = PAD_X(10) + 196 + 48 = 254) WITHOUT dragging or lifting
    renderedFrames.length = 0;
    fireEvent.pointerDown(track, { pointerId: 2, clientX: 250 });

    for (let i = 0; i < 8 && rafQueue.length > 0; i++) {
      const cb = rafQueue.shift();
      nowMs += 16;
      act(() => {
        cb?.(nowMs);
      });
    }

    const pressedCx = renderedFrames[renderedFrames.length - 1]?.thumbCx ?? 0;
    expect(pressedCx).toBeGreaterThan(restingCx + 20);
    expect(handleChange).not.toHaveBeenCalled();

    fireEvent.pointerUp(track, { pointerId: 2, clientX: 250 });
    expect(handleChange).toHaveBeenCalledWith('year');
  });
});
