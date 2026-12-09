import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  triggerHaptic,
  runWithDeferredIosHaptic,
  flushDeferredIosHaptic,
  resetHapticsStateForTest,
} from '../../src/utils/haptics';

describe('haptics utility', () => {
  const originalVibrate = navigator.vibrate;
  const originalUserAgent = navigator.userAgent;

  beforeEach(() => {
    resetHapticsStateForTest();
  });

  afterEach(() => {
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      writable: true,
      value: originalVibrate,
    });
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: originalUserAgent,
    });
    resetHapticsStateForTest();
  });

  it('uses stronger tactile vibration durations on Android / Vibration API devices', () => {
    const vibrateMock = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      writable: true,
      value: vibrateMock,
    });

    triggerHaptic('tap');
    triggerHaptic('medium');
    triggerHaptic('confirm');

    expect(vibrateMock).toHaveBeenNthCalledWith(1, 18);
    expect(vibrateMock).toHaveBeenNthCalledWith(2, 24);
    expect(vibrateMock).toHaveBeenNthCalledWith(3, 28);
  });

  it('triggers hidden rendered iOS switch label click on iOS Safari without Vibration API', () => {
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
    });

    triggerHaptic('tap');

    const switchInput = document.getElementById('__hamsterstash_ios_haptic_switch__') as HTMLInputElement | null;
    expect(switchInput).not.toBeNull();
    expect(switchInput?.type).toBe('checkbox');
    expect(switchInput?.hasAttribute('switch')).toBe(true);
    expect(switchInput?.parentElement?.style.display).not.toBe('none');
    expect(switchInput?.checked).toBe(true);

    triggerHaptic('confirm');
    expect(switchInput?.checked).toBe(false);
  });

  it('defers iOS switch haptic during pointerdown and flushes exactly once on release', () => {
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
    });

    runWithDeferredIosHaptic(() => {
      triggerHaptic('tap');
    });

    expect(document.getElementById('__hamsterstash_ios_haptic_switch__')).toBeNull();

    flushDeferredIosHaptic();
    const switchInput = document.getElementById('__hamsterstash_ios_haptic_switch__') as HTMLInputElement | null;
    expect(switchInput).not.toBeNull();
    expect(switchInput?.checked).toBe(true);

    flushDeferredIosHaptic();
    expect(switchInput?.checked).toBe(true);
  });

  it('fires Android vibration immediately even inside runWithDeferredIosHaptic', () => {
    const vibrateMock = vi.fn().mockReturnValue(true);
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      writable: true,
      value: vibrateMock,
    });

    runWithDeferredIosHaptic(() => {
      triggerHaptic('tap');
    });

    expect(vibrateMock).toHaveBeenCalledTimes(1);
    expect(vibrateMock).toHaveBeenCalledWith(18);

    flushDeferredIosHaptic();
    expect(vibrateMock).toHaveBeenCalledTimes(1);
  });

  it('does not inject iOS switch DOM on non-iOS browsers without Vibration API', () => {
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
    });

    triggerHaptic('tap');
    expect(document.getElementById('__hamsterstash_ios_haptic_switch__')).toBeNull();
  });
});
