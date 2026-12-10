export type HapticStyle = 'tick' | 'tap' | 'medium' | 'confirm' | 'warning';

const TICK_THROTTLE_MS = 35;

const VIBRATE_PATTERN: Record<HapticStyle, VibratePattern> = {
  tick: 4,
  tap: 6,
  medium: 10,
  confirm: 10,
  warning: [10, 35, 12],
};

let lastTickTimestamp = -Infinity;

export function resetHapticThrottle(): void {
  lastTickTimestamp = -Infinity;
}

export function supportsVibrate(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

export function isIosWebKit(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/i.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
}

export function shouldUseIosSwitchOverlay(): boolean {
  return !supportsVibrate() && isIosWebKit();
}

export function triggerHaptic(style: HapticStyle = 'tap'): void {
  if (!supportsVibrate()) return;
  if (style === 'tick') {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - lastTickTimestamp < TICK_THROTTLE_MS) return;
    lastTickTimestamp = now;
  }
  try {
    navigator.vibrate(VIBRATE_PATTERN[style]);
  } catch {
    void 0;
  }
}
