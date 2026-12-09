export type HapticStyle = 'tap' | 'medium' | 'confirm';

const VIBRATE_DURATION_MS: Record<HapticStyle, number> = {
  tap: 18,
  medium: 24,
  confirm: 28,
};

const IOS_HAPTIC_SWITCH_ID = '__hamsterstash_ios_haptic_switch__';

let cachedIosLabel: HTMLLabelElement | null = null;
let deferIosUntilRelease = false;
let hasDeferredIosHaptic = false;

function supportsVibrate(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

function isIosWebKit(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/i.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
}

function getOrCreateIosHapticLabel(): HTMLLabelElement | null {
  if (typeof document === 'undefined' || !document.body) return null;
  if (cachedIosLabel && cachedIosLabel.isConnected) return cachedIosLabel;

  const existing = document.querySelector<HTMLLabelElement>(`label[for="${IOS_HAPTIC_SWITCH_ID}"]`);
  if (existing) {
    cachedIosLabel = existing;
    return existing;
  }

  // Safari 18+ fires native Taptic Engine haptics when toggling a rendered switch via its label;
  // display:none prevents WebKit from triggering the switch haptic.
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.position = 'fixed';
  host.style.top = '0';
  host.style.left = '0';
  host.style.width = '1px';
  host.style.height = '1px';
  host.style.opacity = '0.001';
  host.style.pointerEvents = 'none';
  host.style.overflow = 'hidden';
  host.style.zIndex = '-1';

  const input = document.createElement('input');
  input.type = 'checkbox';
  input.id = IOS_HAPTIC_SWITCH_ID;
  input.setAttribute('switch', '');
  input.tabIndex = -1;
  input.setAttribute('aria-hidden', 'true');

  const label = document.createElement('label');
  label.htmlFor = IOS_HAPTIC_SWITCH_ID;
  label.setAttribute('aria-hidden', 'true');

  host.appendChild(input);
  host.appendChild(label);
  document.body.appendChild(host);
  cachedIosLabel = label;
  return label;
}

function triggerIosSwitchHaptic(): void {
  const label = getOrCreateIosHapticLabel();
  if (!label) return;
  try {
    label.click();
  } catch {
    void 0;
  }
}

export function triggerHaptic(style: HapticStyle = 'tap'): void {
  if (supportsVibrate()) {
    try {
      navigator.vibrate(VIBRATE_DURATION_MS[style]);
    } catch {
      void 0;
    }
    return;
  }

  if (!isIosWebKit()) return;

  if (deferIosUntilRelease) {
    hasDeferredIosHaptic = true;
    return;
  }

  triggerIosSwitchHaptic();
}

export function runWithDeferredIosHaptic(fn: () => void): void {
  deferIosUntilRelease = true;
  try {
    fn();
  } finally {
    deferIosUntilRelease = false;
  }
}

export function flushDeferredIosHaptic(): void {
  if (!hasDeferredIosHaptic) return;
  hasDeferredIosHaptic = false;
  if (!supportsVibrate() && isIosWebKit()) {
    triggerIosSwitchHaptic();
  }
}

export function resetHapticsStateForTest(): void {
  cachedIosLabel = null;
  deferIosUntilRelease = false;
  hasDeferredIosHaptic = false;
  if (typeof document !== 'undefined') {
    const existing = document.getElementById(IOS_HAPTIC_SWITCH_ID);
    existing?.parentElement?.remove();
  }
}
