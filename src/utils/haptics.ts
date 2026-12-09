export type HapticStyle = 'tap' | 'medium' | 'confirm';

const VIBRATE_DURATION_MS: Record<HapticStyle, number> = {
  tap: 10,
  medium: 14,
  confirm: 15,
};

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
  try {
    navigator.vibrate(VIBRATE_DURATION_MS[style]);
  } catch {
    void 0;
  }
}
