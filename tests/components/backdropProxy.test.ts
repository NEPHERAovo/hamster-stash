import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  getBackdropProxyScale,
  paintBackdropStrip,
} from '../../src/components/ui/liquid-glass/backdropProxy';
import {
  createDockBackdropBandState,
  sampleDockBackdropFrame,
} from '../../src/components/ui/liquid-glass/dockBackdropController';

function createMockCanvasContext() {
  const gradient = { addColorStop: vi.fn() };
  return {
    save: vi.fn(),
    restore: vi.fn(),
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    rect: vi.fn(),
    scale: vi.fn(),
    createRadialGradient: vi.fn(() => gradient),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    roundRect: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    closePath: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    setLineDash: vi.fn(),
    clip: vi.fn(),
    drawImage: vi.fn(),
    fillText: vi.fn(),
    translate: vi.fn(),
    getImageData: vi.fn(() => ({
      data: new Uint8ClampedArray([240, 244, 250, 255, 240, 244, 250, 255]),
    })),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
  } as unknown as CanvasRenderingContext2D;
}

describe('paintBackdropStrip', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('paints intersecting scroll-content cards and text while skipping excluded dock shell', () => {
    const scrollRoot = document.createElement('div');
    scrollRoot.className = 'main-scroll-content';
    const card = document.createElement('div');
    card.style.backgroundColor = 'rgb(255, 255, 255)';
    card.style.borderTopLeftRadius = '22px';
    const label = document.createElement('span');
    label.textContent = '餐饮';
    const amount = document.createElement('span');
    amount.textContent = '-¥42.50';
    card.appendChild(label);
    card.appendChild(amount);
    scrollRoot.appendChild(card);

    const dockShell = document.createElement('div');
    dockShell.id = 'dock-shell';
    dockShell.textContent = '账本';

    document.body.appendChild(scrollRoot);
    document.body.appendChild(dockShell);

    const rect = {
      left: 16,
      top: 720,
      right: 374,
      bottom: 810,
      width: 358,
      height: 90,
      x: 16,
      y: 720,
      toJSON: () => ({}),
    };
    vi.spyOn(scrollRoot, 'getBoundingClientRect').mockReturnValue(rect);
    vi.spyOn(card, 'getBoundingClientRect').mockReturnValue(rect);
    vi.spyOn(label, 'getBoundingClientRect').mockReturnValue({
      ...rect,
      width: 60,
      height: 20,
      right: 76,
      bottom: 740,
    });
    vi.spyOn(amount, 'getBoundingClientRect').mockReturnValue({
      ...rect,
      left: 280,
      width: 80,
      height: 20,
      right: 360,
      bottom: 740,
    });
    vi.spyOn(dockShell, 'getBoundingClientRect').mockReturnValue(rect);

    const canvas = document.createElement('canvas');
    const ctx = createMockCanvasContext();

    const result = paintBackdropStrip(
      canvas,
      ctx,
      { left: 0, top: 720, width: 390, height: 98 },
      false,
      dockShell
    );

    expect(result.luma).toBeGreaterThan(0.8);
    expect(ctx.createRadialGradient).toHaveBeenCalledTimes(1);
    expect(ctx.fillText).toHaveBeenCalledWith('餐饮', expect.any(Number), expect.any(Number), expect.any(Number));
    expect(ctx.fillText).toHaveBeenCalledWith('-¥42.50', expect.any(Number), expect.any(Number), expect.any(Number));
    expect(ctx.fillText).not.toHaveBeenCalledWith('账本', expect.any(Number), expect.any(Number), expect.any(Number));
  });

  it('keeps constant bandHeight, skips trailing-edge recaptures, and shifts incrementally on reband', () => {
    const scrollRoot = document.createElement('div');
    scrollRoot.className = 'main-scroll-content';
    scrollRoot.scrollTop = 100;
    const dockShell = document.createElement('div');
    dockShell.id = 'dock-shell';
    document.body.appendChild(scrollRoot);
    document.body.appendChild(dockShell);

    const rootRect = {
      left: 0,
      top: 0,
      right: 390,
      bottom: 844,
      width: 390,
      height: 844,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    };
    vi.spyOn(scrollRoot, 'getBoundingClientRect').mockReturnValue(rootRect);

    const backdropCanvas = document.createElement('canvas');
    const backdropCtx = createMockCanvasContext();
    const sliceCanvas = document.createElement('canvas');
    const sliceCtx = createMockCanvasContext();
    const sliceWrapCanvas = document.createElement('canvas');
    const sliceWrapCtx = createMockCanvasContext();
    const band = createDockBackdropBandState();
    const timing = {
      dirty: true,
      trackUntil: 0,
      scrollTrackUntil: 1000,
      pauseUntil: 0,
      settleCaptureAt: 0,
      lastPassiveCapture: 0,
      luma: 0.92,
    };
    const rect = { left: 40, top: 720, width: 276, height: 58 };

    const first = sampleDockBackdropFrame({
      now: 100,
      rect,
      padX: 24,
      padY: 20,
      isDark: false,
      dockShell,
      backdropCanvas,
      backdropCtx,
      sliceCanvas,
      sliceCtx,
      sliceWrapCanvas,
      sliceWrapCtx,
      band,
      timing,
      canCapture: true,
    });
    expect(first.captured).toBe(true);
    expect(first.fullUpload).toBe(true);
    const scale = getBackdropProxyScale();
    const expectedPixelH = Math.round((98 + 720) * scale);
    expect(first.bandHeight).toBeCloseTo(expectedPixelH / scale, 2);
    expect(backdropCanvas.height).toBe(expectedPixelH);

    scrollRoot.scrollTop = 155;
    const fastSecond = sampleDockBackdropFrame({
      now: 116,
      rect,
      padX: 24,
      padY: 20,
      isDark: false,
      dockShell,
      backdropCanvas,
      backdropCtx,
      sliceCanvas,
      sliceCtx,
      sliceWrapCanvas,
      sliceWrapCtx,
      band,
      timing,
      canCapture: true,
    });
    expect(fastSecond.captured).toBe(false);
    expect(fastSecond.bandHeight).toBe(first.bandHeight);

    scrollRoot.scrollTop = 430;
    const reband = sampleDockBackdropFrame({
      now: 164,
      rect,
      padX: 24,
      padY: 20,
      isDark: false,
      dockShell,
      backdropCanvas,
      backdropCtx,
      sliceCanvas,
      sliceCtx,
      sliceWrapCanvas,
      sliceWrapCtx,
      band,
      timing,
      canCapture: true,
    });
    expect(reband.captured).toBe(true);
    expect(reband.fullUpload).toBe(false);
    expect(reband.sliceUploads.length).toBeGreaterThanOrEqual(1);
    expect(reband.bandHeight).toBe(first.bandHeight);
    expect(sliceCtx.fillRect).toHaveBeenCalled();
  });

  it('holds previous scaleY and offsetY when tab switch pauses capture', () => {
    const tabA = document.createElement('div');
    tabA.className = 'main-scroll-content';
    tabA.scrollTop = 120;
    const tabB = document.createElement('div');
    tabB.className = 'main-scroll-content';
    tabB.scrollTop = 0;
    const dockShell = document.createElement('div');
    dockShell.id = 'dock-shell';
    document.body.appendChild(tabA);
    document.body.appendChild(dockShell);

    const rootRect = {
      left: 0,
      top: 0,
      right: 390,
      bottom: 844,
      width: 390,
      height: 844,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    };
    const emptyRect = { ...rootRect, width: 0, height: 0, right: 0, bottom: 0 };
    vi.spyOn(tabA, 'getBoundingClientRect').mockReturnValue(rootRect);
    vi.spyOn(tabB, 'getBoundingClientRect').mockReturnValue(emptyRect);

    const backdropCanvas = document.createElement('canvas');
    const backdropCtx = createMockCanvasContext();
    const band = createDockBackdropBandState();
    const timing = {
      dirty: true,
      trackUntil: 0,
      scrollTrackUntil: 0,
      pauseUntil: 0,
      settleCaptureAt: 0,
      lastPassiveCapture: 0,
      luma: 0.92,
    };
    const rect = { left: 40, top: 720, width: 276, height: 58 };

    const initial = sampleDockBackdropFrame({
      now: 100,
      rect,
      padX: 24,
      padY: 20,
      isDark: false,
      dockShell,
      backdropCanvas,
      backdropCtx,
      band,
      timing,
      canCapture: true,
    });
    expect(initial.captured).toBe(true);
    expect(initial.scaleY).toBeLessThan(0.2);

    document.body.appendChild(tabB);
    vi.spyOn(tabA, 'getBoundingClientRect').mockReturnValue(emptyRect);
    vi.spyOn(tabB, 'getBoundingClientRect').mockReturnValue(rootRect);
    timing.dirty = true;
    timing.pauseUntil = 180;
    timing.trackUntil = 580;

    const pausedSwitch = sampleDockBackdropFrame({
      now: 130,
      rect,
      padX: 24,
      padY: 20,
      isDark: false,
      dockShell,
      backdropCanvas,
      backdropCtx,
      band,
      timing,
      canCapture: true,
    });
    expect(pausedSwitch.captured).toBe(false);
    expect(pausedSwitch.scaleY).toBe(initial.scaleY);
    expect(pausedSwitch.offsetY).toBe(initial.offsetY);
  });

  it('tracks tab switch transitions with lightweight strip slices, waits for new scroll root, and fades smoothly', () => {
    const tabA = document.createElement('div');
    tabA.className = 'main-scroll-content';
    const tabB = document.createElement('div');
    tabB.className = 'main-scroll-content';
    const dockShell = document.createElement('div');
    dockShell.id = 'dock-shell';
    document.body.appendChild(tabA);
    document.body.appendChild(dockShell);

    const rootRect = {
      left: 0,
      top: 0,
      right: 390,
      bottom: 844,
      width: 390,
      height: 844,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    };
    const emptyRect = { ...rootRect, width: 0, height: 0, right: 0, bottom: 0 };
    vi.spyOn(tabA, 'getBoundingClientRect').mockReturnValue(rootRect);
    vi.spyOn(tabB, 'getBoundingClientRect').mockReturnValue(emptyRect);

    const backdropCanvas = document.createElement('canvas');
    const backdropCtx = createMockCanvasContext();
    const sliceCanvas = document.createElement('canvas');
    const sliceCtx = createMockCanvasContext();
    const band = createDockBackdropBandState();
    const timing = {
      dirty: true,
      trackUntil: 0,
      scrollTrackUntil: 0,
      pauseUntil: 0,
      settleCaptureAt: 0,
      lastPassiveCapture: 0,
      luma: 0.92,
      switchStartAt: 0,
      transitionUntil: 0,
      lastTransitionCapture: 0,
      transitionFadeStart: 0,
      awaitingNewRoot: null as HTMLElement | null,
    };
    const rect = { left: 40, top: 720, width: 276, height: 58 };

    const init = sampleDockBackdropFrame({
      now: 100,
      rect,
      padX: 24,
      padY: 20,
      isDark: false,
      dockShell,
      backdropCanvas,
      backdropCtx,
      sliceCanvas,
      sliceCtx,
      band,
      timing,
      canCapture: true,
    });
    expect(init.captured).toBe(true);
    expect(init.backdropMix).toBe(1);

    // Begin tab switch while tabA is still hiding and tabB hasn't mounted yet.
    timing.switchStartAt = 200;
    timing.transitionFadeStart = 0;
    timing.awaitingNewRoot = band.scrollRoot;
    timing.pauseUntil = 245;
    timing.transitionUntil = 660;
    timing.settleCaptureAt = 660;
    timing.dirty = true;
    vi.spyOn(tabA, 'getBoundingClientRect').mockReturnValue(emptyRect);

    const awaitingMount = sampleDockBackdropFrame({
      now: 260,
      rect,
      padX: 24,
      padY: 20,
      isDark: false,
      dockShell,
      backdropCanvas,
      backdropCtx,
      sliceCanvas,
      sliceCtx,
      band,
      timing,
      canCapture: true,
    });
    expect(awaitingMount.captured).toBe(false);
    expect(awaitingMount.backdropMix).toBe(0);

    // Mount tabB: should capture cheap strip slice (dstY: 0), NOT full 818px band, and start fade-in.
    document.body.appendChild(tabB);
    vi.spyOn(tabB, 'getBoundingClientRect').mockReturnValue(rootRect);
    const firstStrip = sampleDockBackdropFrame({
      now: 270,
      rect,
      padX: 24,
      padY: 20,
      isDark: false,
      dockShell,
      backdropCanvas,
      backdropCtx,
      sliceCanvas,
      sliceCtx,
      band,
      timing,
      canCapture: true,
    });
    expect(firstStrip.captured).toBe(true);
    expect(firstStrip.fullUpload).toBe(false);
    expect(firstStrip.sliceUploads).toHaveLength(1);
    expect(firstStrip.sliceUploads[0].dstY).toBe(0);
    expect(firstStrip.offsetY).toBe(0);

    // Mid fade-in between strip intervals: smoothly ramps backdropMix without recapturing.
    const midFade = sampleDockBackdropFrame({
      now: 340,
      rect,
      padX: 24,
      padY: 20,
      isDark: false,
      dockShell,
      backdropCanvas,
      backdropCtx,
      sliceCanvas,
      sliceCtx,
      band,
      timing,
      canCapture: true,
    });
    expect(midFade.captured).toBe(true);
    expect(midFade.fullUpload).toBe(false);
    expect(midFade.backdropMix).toBeGreaterThan(0.4);
    expect(midFade.backdropMix).toBeLessThan(1);

    // At settleCaptureAt: promotes cleanly to full Ring Buffer band.
    const settled = sampleDockBackdropFrame({
      now: 665,
      rect,
      padX: 24,
      padY: 20,
      isDark: false,
      dockShell,
      backdropCanvas,
      backdropCtx,
      sliceCanvas,
      sliceCtx,
      band,
      timing,
      canCapture: true,
    });
    expect(settled.captured).toBe(true);
    expect(settled.fullUpload).toBe(true);
    expect(settled.backdropMix).toBe(1);
  });

  it('paints viewBox chart SVGs with bars, polylines, labels, and per-shape opacity', () => {
    const scrollRoot = document.createElement('div');
    scrollRoot.className = 'main-scroll-content';
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 360 144');
    const bar = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bar.setAttribute('x', '200');
    bar.setAttribute('y', '20');
    bar.setAttribute('width', '20');
    bar.setAttribute('height', '90');
    bar.setAttribute('rx', '4');
    bar.style.fill = 'rgb(189, 88, 64)';
    bar.style.opacity = '0.45';
    const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    line.setAttribute('points', '40,100 120,80 210,30');
    line.style.fill = 'none';
    line.style.stroke = 'rgb(90, 96, 110)';
    const label = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    label.setAttribute('x', '210');
    label.setAttribute('y', '136');
    label.style.fill = 'rgb(17, 19, 24)';
    label.textContent = '12月';
    svg.appendChild(bar);
    svg.appendChild(line);
    svg.appendChild(label);
    scrollRoot.appendChild(svg);
    document.body.appendChild(scrollRoot);

    const rect = {
      left: 16,
      top: 700,
      right: 376,
      bottom: 844,
      width: 360,
      height: 144,
      x: 16,
      y: 700,
      toJSON: () => ({}),
    };
    vi.spyOn(scrollRoot, 'getBoundingClientRect').mockReturnValue(rect);
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue(rect);

    const canvas = document.createElement('canvas');
    const ctx = createMockCanvasContext();
    paintBackdropStrip(canvas, ctx, { left: 0, top: 720, width: 390, height: 98 }, false, null);

    expect(ctx.roundRect).toHaveBeenCalledWith(200, 20, 20, 90, 4);
    expect(ctx.stroke).toHaveBeenCalled();
    expect(ctx.fillText).toHaveBeenCalledWith('12月', 210, 136);
  });

  it('paints offscreen Ring Buffer slices below viewport-clipped scroll container bottom', () => {
    const scrollRoot = document.createElement('div');
    scrollRoot.className = 'main-scroll-content';
    const contentWrap = document.createElement('div');
    const farCard = document.createElement('div');
    farCard.style.backgroundColor = 'rgb(255, 255, 255)';
    const farLabel = document.createElement('span');
    farLabel.textContent = '二屏账单';
    farCard.appendChild(farLabel);
    contentWrap.appendChild(farCard);
    scrollRoot.appendChild(contentWrap);
    document.body.appendChild(scrollRoot);

    // Scroll container is clipped to viewport height (bottom = 844), while scrolled child
    // sits below the viewport (top = 920, bottom = 1000) for Ring Buffer pre-paint slice.
    vi.spyOn(scrollRoot, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 56,
      right: 390,
      bottom: 844,
      width: 390,
      height: 788,
      x: 0,
      y: 56,
      toJSON: () => ({}),
    });
    vi.spyOn(contentWrap, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: -600,
      right: 390,
      bottom: 1800,
      width: 390,
      height: 2400,
      x: 0,
      y: -600,
      toJSON: () => ({}),
    });
    vi.spyOn(farCard, 'getBoundingClientRect').mockReturnValue({
      left: 16,
      top: 920,
      right: 374,
      bottom: 1000,
      width: 358,
      height: 80,
      x: 16,
      y: 920,
      toJSON: () => ({}),
    });
    vi.spyOn(farLabel, 'getBoundingClientRect').mockReturnValue({
      left: 28,
      top: 940,
      right: 120,
      bottom: 964,
      width: 92,
      height: 24,
      x: 28,
      y: 940,
      toJSON: () => ({}),
    });

    const canvas = document.createElement('canvas');
    const ctx = createMockCanvasContext();
    paintBackdropStrip(
      canvas,
      ctx,
      { left: 16, top: 880, width: 324, height: 180 },
      false,
      null,
      { scrollRoot }
    );

    expect(ctx.fillText).toHaveBeenCalledWith('二屏账单', expect.any(Number), expect.any(Number), expect.any(Number));
  });
});
