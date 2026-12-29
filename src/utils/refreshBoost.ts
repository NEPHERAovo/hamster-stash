let activeBoostCount = 0;
let boosterEl: HTMLDivElement | null = null;

function ensureBoosterElement(): HTMLDivElement | null {
  if (typeof document === 'undefined' || !document.body) return null;
  if (boosterEl && boosterEl.isConnected) return boosterEl;
  const el = document.createElement('div');
  el.className = 'liquid-glass-refresh-booster';
  el.dataset.active = 'false';
  el.setAttribute('aria-hidden', 'true');
  document.body.appendChild(el);
  boosterEl = el;
  return el;
}

export function acquireRefreshBoost(): () => void {
  const el = ensureBoosterElement();
  activeBoostCount += 1;
  if (el && el.dataset.active !== 'true') {
    el.dataset.active = 'true';
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeBoostCount = Math.max(0, activeBoostCount - 1);
    if (activeBoostCount === 0 && boosterEl) {
      boosterEl.dataset.active = 'false';
    }
  };
}
