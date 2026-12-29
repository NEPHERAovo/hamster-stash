import { LiquidGlassRenderer } from './LiquidGlassRenderer';
import { createLiquidSpringEngine } from './liquidSpringEngine';

const SIDE_PAD = 6;
const PAD_X = 18;
const PAD_Y = 20;

export type DockWorkerInMessage =
  | { type: 'init'; canvas: OffscreenCanvas }
  | {
      type: 'config';
      dockW: number;
      dockH: number;
      dpr: number;
      isDark: boolean;
      tabCount: number;
      activeIdx: number;
      isPointerDown: boolean;
      isDragging: boolean;
      pressTarget: number;
    }
  | {
      type: 'drag';
      x: number;
      velocityX: number;
      edgePushX: number;
      activeIdx: number;
    }
  | {
      type: 'scrollUv';
      bandId: number;
      currentScrollTop: number;
      canvasH: number;
      scrolling: boolean;
    }
  | {
      type: 'textures';
      inactive: ImageBitmap;
      active: ImageBitmap;
    }
  | {
      type: 'backdrop';
      bitmap: ImageBitmap;
      luma: number;
      bandId: number;
      capturedScrollTop: number;
      overscanTop: number;
      bandHeight: number;
      canvasH: number;
    }
  | { type: 'visibility'; hidden: boolean }
  | { type: 'dispose' };

export type DockWorkerOutMessage =
  | { type: 'ready' }
  | { type: 'init-failed' }
  | { type: 'context-lost' }
  | { type: 'context-restored' }
  | { type: 'boost'; active: boolean };

let renderer: LiquidGlassRenderer | null = null;
let offscreenCanvas: OffscreenCanvas | null = null;
const springEngine = createLiquidSpringEngine();
let rafId: number | null = null;
let lastTime = 0;
let isHidden = false;
let lastBoost = false;
let lastTabCount = 0;
let disposed = false;

let activeBand: {
  bandId: number;
  capturedScrollTop: number;
  overscanTop: number;
  bandHeight: number;
  canvasH: number;
} | null = null;

const state = {
  dockW: 0,
  dockH: 58,
  dpr: 2,
  isDark: false,
  tabCount: 3,
  activeIdx: 0,
  isPointerDown: false,
  isDragging: false,
  pressTarget: 0,
  backdropLuma: 0.92,
  backdropUvScaleY: 1.0,
  backdropUvOffsetY: 0.0,
  scrollingUntil: 0,
};

function postOut(msg: DockWorkerOutMessage): void {
  self.postMessage(msg);
}

function schedule(): void {
  if (disposed || isHidden || !renderer || rafId !== null) return;
  lastTime = 0;
  rafId = requestAnimationFrame(render);
}

function render(now: number): void {
  rafId = null;
  if (disposed || !renderer || renderer.gl.isContextLost()) return;
  if (state.dockW <= 0 || state.dockH <= 0) return;

  const dt = lastTime === 0 ? 1 / 120 : Math.min(0.033, Math.max(0.001, (now - lastTime) / 1000));
  lastTime = now;

  const canvasW = state.dockW + PAD_X * 2;
  const canvasH = state.dockH + PAD_Y * 2;
  const pixelW = Math.round(canvasW * state.dpr);
  const pixelH = Math.round(canvasH * state.dpr);
  renderer.resize(pixelW, pixelH);

  const usableW = state.dockW - SIDE_PAD * 2;
  const colW = usableW / Math.max(1, state.tabCount);
  const targetX = SIDE_PAD + colW * (state.activeIdx + 0.5);

  if (lastTabCount !== state.tabCount) {
    lastTabCount = state.tabCount;
    springEngine.resetTarget(targetX);
  }

  const spring = springEngine.step(
    dt,
    targetX,
    state.isDragging,
    state.pressTarget,
    colW,
    state.dockH
  );

  const dockR = Math.min(state.dockH * 0.5, 29);
  renderer.draw({
    canvasW,
    canvasH,
    dpr: state.dpr,
    isDark: state.isDark,
    dockCx: PAD_X + state.dockW * 0.5 + spring.dockOffsetX,
    dockCy: PAD_Y + state.dockH * 0.5,
    dockHalfW: state.dockW * 0.5 * spring.dockScale,
    dockHalfH: state.dockH * 0.5,
    dockRadius: dockR,
    dropCx: PAD_X + spring.dropletX + spring.dockOffsetX,
    dropCy: PAD_Y + state.dockH * 0.5,
    dropHalfW: spring.dropHalfW,
    dropHalfH: spring.dropHalfH,
    dropRadius: spring.dropR,
    trigger: spring.smoothTrigger,
    dockGlow: spring.dockGlow,
    dockExpand: spring.dockExpand,
    deform: spring.deform,
    flowSkew: spring.flowSkew,
    velocityX: spring.dropletVelX,
    backdropLuma: state.backdropLuma,
    dockShiftX: spring.dockOffsetX,
    backdropUvScaleY: state.backdropUvScaleY,
    backdropUvOffsetY: state.backdropUvOffsetY,
    refraction: 1.48,
    dispersion: 1.25,
    rimStrength: 0.92,
  });

  const isScrolling = now < state.scrollingUntil;
  const boost =
    state.isPointerDown ||
    state.isDragging ||
    isScrolling ||
    Math.abs(spring.dropletVelX) >= 0.5 ||
    spring.smoothTrigger >= 0.002;
  if (boost !== lastBoost) {
    lastBoost = boost;
    postOut({ type: 'boost', active: boost });
  }

  const isAnimating =
    state.isPointerDown ||
    state.isDragging ||
    state.pressTarget > 0 ||
    isScrolling ||
    Math.abs(spring.dropletX - targetX) >= 0.08 ||
    Math.abs(spring.dropletVelX) >= 0.5 ||
    Math.abs(spring.dockOffsetX) >= 0.04 ||
    spring.pressAmount >= 0.002 ||
    spring.smoothTrigger >= 0.002 ||
    spring.dockGlow >= 0.002 ||
    Math.abs(spring.dockExpand) >= 0.002 ||
    Math.abs(spring.deform) >= 0.002 ||
    Math.abs(spring.flowSkew) >= 0.002;

  if (!disposed && isAnimating) {
    rafId = requestAnimationFrame(render);
  }
}

self.onmessage = (e: MessageEvent<DockWorkerInMessage>) => {
  const msg = e.data;
  if (msg.type === 'init') {
    offscreenCanvas = msg.canvas;
    offscreenCanvas.addEventListener('webglcontextlost', (ev) => {
      ev.preventDefault();
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      postOut({ type: 'context-lost' });
    });
    offscreenCanvas.addEventListener('webglcontextrestored', () => {
      postOut({ type: 'context-restored' });
    });
    renderer = LiquidGlassRenderer.create(offscreenCanvas);
    if (!renderer) {
      postOut({ type: 'init-failed' });
      return;
    }
    postOut({ type: 'ready' });
    schedule();
    return;
  }

  if (msg.type === 'config') {
    state.dockW = msg.dockW;
    state.dockH = msg.dockH;
    state.dpr = msg.dpr;
    state.isDark = msg.isDark;
    state.tabCount = msg.tabCount;
    state.activeIdx = msg.activeIdx;
    state.isPointerDown = msg.isPointerDown;
    state.isDragging = msg.isDragging;
    state.pressTarget = msg.pressTarget;
    schedule();
    return;
  }

  if (msg.type === 'drag') {
    state.activeIdx = msg.activeIdx;
    state.isDragging = true;
    springEngine.setDragPosition(msg.x, msg.velocityX, msg.edgePushX);
    schedule();
    return;
  }

  if (msg.type === 'scrollUv') {
    if (activeBand && activeBand.bandId === msg.bandId) {
      const liveDelta = msg.currentScrollTop - activeBand.capturedScrollTop;
      state.backdropUvScaleY = msg.canvasH / Math.max(1, activeBand.bandHeight);
      state.backdropUvOffsetY =
        (activeBand.overscanTop + liveDelta) / Math.max(1, activeBand.bandHeight);
    }
    if (msg.scrolling) {
      state.scrollingUntil = performance.now() + 260;
    }
    schedule();
    return;
  }

  if (msg.type === 'textures') {
    if (renderer) {
      renderer.uploadGlyphSource('inactive', msg.inactive);
      renderer.uploadGlyphSource('active', msg.active);
    }
    msg.inactive.close();
    msg.active.close();
    schedule();
    return;
  }

  if (msg.type === 'backdrop') {
    state.backdropLuma = msg.luma;
    activeBand = {
      bandId: msg.bandId,
      capturedScrollTop: msg.capturedScrollTop,
      overscanTop: msg.overscanTop,
      bandHeight: msg.bandHeight,
      canvasH: msg.canvasH,
    };
    state.backdropUvScaleY = msg.canvasH / Math.max(1, msg.bandHeight);
    state.backdropUvOffsetY = msg.overscanTop / Math.max(1, msg.bandHeight);
    if (renderer) {
      renderer.uploadBackdropCanvas(msg.bitmap);
    }
    msg.bitmap.close();
    schedule();
    return;
  }

  if (msg.type === 'visibility') {
    isHidden = msg.hidden;
    if (isHidden && rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    } else if (!isHidden) {
      schedule();
    }
    return;
  }

  if (msg.type === 'dispose') {
    disposed = true;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    renderer?.dispose(true);
    renderer = null;
    offscreenCanvas = null;
  }
};
