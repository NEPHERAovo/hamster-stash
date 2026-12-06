import { describe, it, expect, vi, beforeEach } from 'vitest';
import { paintBackdropStrip } from '../../src/components/ui/liquid-glass/backdropProxy';

function createMockCanvasContext() {
  const gradient = { addColorStop: vi.fn() };
  return {
    save: vi.fn(),
    restore: vi.fn(),
    setTransform: vi.fn(),
    clearRect: vi.fn(),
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
    clip: vi.fn(),
    drawImage: vi.fn(),
    fillText: vi.fn(),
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
});
