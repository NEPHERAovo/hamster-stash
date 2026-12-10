import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  triggerHaptic,
  resetHapticThrottle,
  isIosWebKit,
  supportsVibrate,
  shouldUseIosSwitchOverlay,
} from '../../src/utils/haptics';

describe('haptics utility', () => {
  const originalVibrate = navigator.vibrate;
  const originalUserAgent = navigator.userAgent;

  afterEach(() => {
    resetHapticThrottle();
    vi.restoreAllMocks();
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      writable: true,
      value: originalVibrate,
    });
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: originalUserAgent,
    });
  });

  it('uses crisp single-cycle vibration durations on Android / Vibration API devices', () => {
    const vibrateMock = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      writable: true,
      value: vibrateMock,
    });
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (Linux; Android 15; Xiaomi 14) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',
    });

    expect(supportsVibrate()).toBe(true);
    expect(isIosWebKit()).toBe(false);
    expect(shouldUseIosSwitchOverlay()).toBe(false);

    triggerHaptic('tick');
    triggerHaptic('tap');
    triggerHaptic('medium');
    triggerHaptic('confirm');
    triggerHaptic('warning');

    expect(vibrateMock).toHaveBeenNthCalledWith(1, 4);
    expect(vibrateMock).toHaveBeenNthCalledWith(2, 6);
    expect(vibrateMock).toHaveBeenNthCalledWith(3, 10);
    expect(vibrateMock).toHaveBeenNthCalledWith(4, 10);
    expect(vibrateMock).toHaveBeenNthCalledWith(5, [10, 35, 12]);
  });

  it('throttles rapid tick vibrations to avoid buzzing during fast wheel flicks', () => {
    const vibrateMock = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      writable: true,
      value: vibrateMock,
    });
    const nowSpy = vi.spyOn(performance, 'now');
    nowSpy.mockReturnValue(100);
    triggerHaptic('tick');
    nowSpy.mockReturnValue(115);
    triggerHaptic('tick');
    nowSpy.mockReturnValue(140);
    triggerHaptic('tick');

    expect(vibrateMock).toHaveBeenCalledTimes(2);
    expect(vibrateMock).toHaveBeenNthCalledWith(1, 4);
    expect(vibrateMock).toHaveBeenNthCalledWith(2, 4);
  });

  it('enables direct-tap iOS switch overlay on iOS Safari without Vibration API', () => {
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
    });

    expect(supportsVibrate()).toBe(false);
    expect(isIosWebKit()).toBe(true);
    expect(shouldUseIosSwitchOverlay()).toBe(true);

    expect(() => triggerHaptic('tap')).not.toThrow();
  });

  it('disables iOS switch overlay on non-iOS browsers without Vibration API', () => {
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
    });

    expect(supportsVibrate()).toBe(false);
    expect(isIosWebKit()).toBe(false);
    expect(shouldUseIosSwitchOverlay()).toBe(false);
  });
});
