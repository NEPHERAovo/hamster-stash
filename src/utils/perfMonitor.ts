export interface PerfSpanSummary {
  count: number;
  avg: number;
  p95: number;
  max: number;
  total: number;
}

export interface PerfFrameSessionStats {
  label: string;
  frames: number;
  durationMs: number;
  avgFps: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  over8_33msCount: number;
  over8_33msPct: number;
  over16_67msCount: number;
  over16_67msPct: number;
  dockBackdropCaptures: number;
  dockBackdropMaxMs: number;
  dockBackdropTotalMs: number;
  dockDrawCount: number;
  dockDrawP95Ms: number;
  dockDrawMaxMs: number;
}

export interface PerfReport {
  marks: Record<string, number>;
  spans: Record<string, PerfSpanSummary>;
  sessions: PerfFrameSessionStats[];
}

interface HamsterPerfApi {
  startFrameCapture: (label: string) => void;
  stopFrameCapture: () => PerfFrameSessionStats | null;
  getReport: () => PerfReport;
  reset: () => void;
}

declare global {
  interface Window {
    __perfT0?: number;
    __HAMSTER_PERF__?: HamsterPerfApi;
  }
}

function detectPerfEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('perf') === '1';
  } catch {
    return false;
  }
}

function detectHudEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('hud') === '1';
  } catch {
    return false;
  }
}

const PERF_ENABLED = detectPerfEnabled();
const marks: Record<string, number> = {};
const spans: Record<string, number[]> = {};
const completedSessions: PerfFrameSessionStats[] = [];

interface ActiveCapture {
  label: string;
  startedAt: number;
  lastRafAt: number;
  deltas: number[];
  rafId: number | null;
  backdropStartIdx: number;
  drawStartIdx: number;
}

let activeCapture: ActiveCapture | null = null;
let initialized = false;

export function isPerfEnabled(): boolean {
  return PERF_ENABLED;
}

function getOriginT0(): number {
  if (typeof window !== 'undefined' && typeof window.__perfT0 === 'number') {
    return window.__perfT0;
  }
  return 0;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1));
  return sorted[idx];
}

function summarizeValues(values: number[]): PerfSpanSummary {
  if (values.length === 0) {
    return { count: 0, avg: 0, p95: 0, max: 0, total: 0 };
  }
  const sorted = [...values].sort((a, b) => a - b);
  let total = 0;
  for (const v of values) total += v;
  return {
    count: values.length,
    avg: +(total / values.length).toFixed(3),
    p95: +percentile(sorted, 0.95).toFixed(3),
    max: +sorted[sorted.length - 1].toFixed(3),
    total: +total.toFixed(3),
  };
}

export function markPerf(name: string): void {
  if (!PERF_ENABLED || typeof performance === 'undefined') return;
  if (marks[name] !== undefined) return;
  const elapsed = +(performance.now() - getOriginT0()).toFixed(2);
  marks[name] = elapsed;
  try {
    performance.mark(`hamster:${name}`);
  } catch {
    void 0;
  }
}

export function recordPerfSpan(name: string, durationMs: number): void {
  if (!PERF_ENABLED) return;
  const list = spans[name] ?? (spans[name] = []);
  if (list.length < 4000) {
    list.push(durationMs);
  }
}

export async function measurePerfAsync<T>(name: string, fn: () => Promise<T>): Promise<T> {
  if (!PERF_ENABLED || typeof performance === 'undefined') {
    return fn();
  }
  const start = performance.now();
  try {
    return await fn();
  } finally {
    recordPerfSpan(name, performance.now() - start);
  }
}

function startFrameCapture(label: string): void {
  if (!PERF_ENABLED || typeof requestAnimationFrame === 'undefined') return;
  if (activeCapture && activeCapture.rafId !== null) {
    cancelAnimationFrame(activeCapture.rafId);
  }
  const session: ActiveCapture = {
    label,
    startedAt: performance.now(),
    lastRafAt: 0,
    deltas: [],
    rafId: null,
    backdropStartIdx: (spans['dock.backdropCapture'] || []).length,
    drawStartIdx: (spans['dock.webglDraw'] || []).length,
  };
  const tick = (now: number) => {
    if (activeCapture !== session) return;
    if (session.lastRafAt > 0) {
      session.deltas.push(now - session.lastRafAt);
    }
    session.lastRafAt = now;
    session.rafId = requestAnimationFrame(tick);
  };
  activeCapture = session;
  session.rafId = requestAnimationFrame(tick);
}

function stopFrameCapture(): PerfFrameSessionStats | null {
  if (!activeCapture) return null;
  const session = activeCapture;
  activeCapture = null;
  if (session.rafId !== null && typeof cancelAnimationFrame !== 'undefined') {
    cancelAnimationFrame(session.rafId);
  }
  const durationMs = Math.max(1, performance.now() - session.startedAt);
  const deltas = session.deltas;
  const sorted = [...deltas].sort((a, b) => a - b);
  let over8 = 0;
  let over16 = 0;
  for (const dt of deltas) {
    if (dt > 9.5) over8 += 1;
    if (dt > 16.67) over16 += 1;
  }
  const frames = deltas.length;
  const avgFps = frames > 0 ? +(frames / (durationMs / 1000)).toFixed(1) : 0;
  const backdropSlice = (spans['dock.backdropCapture'] || []).slice(session.backdropStartIdx);
  const drawSlice = (spans['dock.webglDraw'] || []).slice(session.drawStartIdx);
  const bdSummary = summarizeValues(backdropSlice);
  const drawSummary = summarizeValues(drawSlice);

  const stats: PerfFrameSessionStats = {
    label: session.label,
    frames,
    durationMs: +durationMs.toFixed(1),
    avgFps,
    p50Ms: +percentile(sorted, 0.5).toFixed(2),
    p95Ms: +percentile(sorted, 0.95).toFixed(2),
    p99Ms: +percentile(sorted, 0.99).toFixed(2),
    maxMs: +(sorted.length > 0 ? sorted[sorted.length - 1] : 0).toFixed(2),
    over8_33msCount: over8,
    over8_33msPct: frames > 0 ? +((over8 / frames) * 100).toFixed(1) : 0,
    over16_67msCount: over16,
    over16_67msPct: frames > 0 ? +((over16 / frames) * 100).toFixed(1) : 0,
    dockBackdropCaptures: bdSummary.count,
    dockBackdropMaxMs: bdSummary.max,
    dockBackdropTotalMs: bdSummary.total,
    dockDrawCount: drawSummary.count,
    dockDrawP95Ms: drawSummary.p95,
    dockDrawMaxMs: drawSummary.max,
  };
  completedSessions.push(stats);
  return stats;
}

function getReport(): PerfReport {
  const spanSummaries: Record<string, PerfSpanSummary> = {};
  for (const [k, vals] of Object.entries(spans)) {
    spanSummaries[k] = summarizeValues(vals);
  }
  return {
    marks: { ...marks },
    spans: spanSummaries,
    sessions: [...completedSessions],
  };
}

function mountLiveHud(): void {
  if (typeof document === 'undefined' || !document.body) return;
  const hud = document.createElement('div');
  hud.style.cssText =
    'position:fixed;top:calc(env(safe-area-inset-top,0px) + 6px);right:8px;z-index:9999;padding:4px 8px;border-radius:10px;background:rgba(15,18,28,0.82);color:#e2f1ff;font:600 10px/1.35 ui-monospace,SFMono-Regular,Menlo,monospace;pointer-events:auto;backdrop-filter:none;';
  const label = document.createElement('span');
  label.textContent = 'PERF ...';
  hud.appendChild(label);
  hud.addEventListener('click', () => {
    const json = JSON.stringify(getReport(), null, 2);
    void navigator.clipboard?.writeText(json).catch(() => undefined);
    label.textContent = 'COPIED JSON';
  });
  document.body.appendChild(hud);

  const windowDeltas: number[] = [];
  let last = 0;
  let lastUpdate = 0;
  const loop = (now: number) => {
    if (last > 0) {
      windowDeltas.push(now - last);
      if (windowDeltas.length > 60) windowDeltas.shift();
    }
    last = now;
    if (now - lastUpdate > 350 && windowDeltas.length > 5) {
      lastUpdate = now;
      const sorted = [...windowDeltas].sort((a, b) => a - b);
      const sum = windowDeltas.reduce((acc, v) => acc + v, 0);
      const fps = Math.round((windowDeltas.length * 1000) / Math.max(1, sum));
      const p95 = percentile(sorted, 0.95).toFixed(1);
      const boot = marks['boot.firstDataPaint'] ?? 0;
      label.textContent = `${fps}fps P95:${p95}ms B:${Math.round(boot)}ms`;
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

export function initPerfMonitor(): void {
  if (!PERF_ENABLED || initialized || typeof window === 'undefined') return;
  initialized = true;
  window.__HAMSTER_PERF__ = {
    startFrameCapture,
    stopFrameCapture,
    getReport,
    reset: () => {
      for (const k of Object.keys(spans)) delete spans[k];
      completedSessions.length = 0;
    },
  };
  if (detectHudEnabled()) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', mountLiveHud, { once: true });
    } else {
      mountLiveHud();
    }
  }
}
