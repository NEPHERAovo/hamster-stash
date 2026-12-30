import { getCachedPath2D } from './drawDockTexture';

export interface StripRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface BackdropSampleResult {
  luma: number;
}

export interface BackdropPaintOptions {
  dirtyViewportTop?: number;
  dirtyViewportBottom?: number;
  skipTextRange?: boolean;
  scrollRoot?: HTMLElement | null;
}

const MAX_TRAVERSE_NODES = 360;
const MAX_RAW_WALK = 900;

export function getBackdropProxyScale(): number {
  if (typeof window === 'undefined') return 1.5;
  const dpr = window.devicePixelRatio || 1;
  return Math.max(1.25, Math.min(1.5, dpr));
}

let sharedTextRange: Range | null = null;

function parseCssAlpha(color: string): number {
  if (!color || color === 'transparent' || color === 'rgba(0, 0, 0, 0)') {
    return 0;
  }
  const slashMatch = /\/\s*([\d.]+)(%?)\s*\)$/.exec(color);
  if (slashMatch) {
    const val = Number(slashMatch[1]);
    return slashMatch[2] === '%' ? val / 100 : val;
  }
  const rgbaMatch = /rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*([\d.]+)\s*\)/.exec(color);
  if (rgbaMatch) {
    return Number(rgbaMatch[1]);
  }
  return 1;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.beginPath();
  if (ctx.roundRect) {
    ctx.roundRect(x, y, w, h, radius);
  } else {
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }
}

function paintModernViewportBackground(
  ctx: CanvasRenderingContext2D,
  strip: StripRect,
  isDark: boolean
): void {
  const vw = typeof window !== 'undefined' ? window.innerWidth || 390 : 390;
  const vh = typeof window !== 'undefined' ? window.innerHeight || 844 : 844;
  const cx = vw * 0.2 - strip.left;
  const cy = -strip.top;
  const outerRadius = Math.hypot(vw, vh) * 0.65;

  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(1, outerRadius));
  if (isDark) {
    grad.addColorStop(0, '#121522');
    grad.addColorStop(0.55, '#090A0D');
    grad.addColorStop(1, '#090A0D');
  } else {
    grad.addColorStop(0, '#EDF1FA');
    grad.addColorStop(0.55, '#F3F4F6');
    grad.addColorStop(1, '#F3F4F6');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, strip.width, strip.height);
}

export function findVisibleScrollRoot(strip: StripRect, excludeEl: HTMLElement | null): HTMLElement | null {
  if (typeof document === 'undefined') return null;

  const candidates = document.querySelectorAll<HTMLElement>('.main-scroll-content');
  let best: HTMLElement | null = null;
  let bestArea = 0;
  let horizFallback: HTMLElement | null = null;
  let bestHorizOverlap = 0;

  for (const el of candidates) {
    if (excludeEl && (el === excludeEl || excludeEl.contains(el))) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;

    const ix = Math.max(0, Math.min(rect.right, strip.left + strip.width) - Math.max(rect.left, strip.left));
    const iy = Math.max(0, Math.min(rect.bottom, strip.top + strip.height) - Math.max(rect.top, strip.top));
    const area = ix * iy;
    if (area > bestArea) {
      bestArea = area;
      best = el;
    } else if (ix > bestHorizOverlap) {
      bestHorizOverlap = ix;
      horizFallback = el;
    }
  }

  return best ?? horizFallback ?? document.getElementById('root');
}

function paintSvgElement(
  ctx: CanvasRenderingContext2D,
  svg: SVGSVGElement,
  strip: StripRect
): void {
  const rect = svg.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  const style = window.getComputedStyle(svg);
  const svgOpacity = style.opacity === '' ? 1 : Number(style.opacity);
  if (style.visibility === 'hidden' || style.display === 'none' || svgOpacity <= 0.02) return;
  const inkColor = style.color || style.stroke || '#111318';

  if (rect.width <= 44 && rect.height <= 44) {
    const viewBox = svg.getAttribute('viewBox');
    const paths = svg.querySelectorAll('path');
    if (paths.length > 0 && typeof Path2D !== 'undefined') {
      const vbParts = viewBox ? viewBox.trim().split(/[\s,]+/).map(Number) : [0, 0, 256, 256];
      const vbW = vbParts[2] > 0 ? vbParts[2] : 256;
      const vbH = vbParts[3] > 0 ? vbParts[3] : 256;
      ctx.save();
      if (svgOpacity < 0.995) ctx.globalAlpha *= svgOpacity;
      ctx.translate(rect.left - strip.left, rect.top - strip.top);
      ctx.scale(rect.width / vbW, rect.height / vbH);
      ctx.fillStyle = inkColor;
      for (const p of paths) {
        const d = p.getAttribute('d');
        if (d) ctx.fill(getCachedPath2D(d));
      }
      ctx.restore();
      return;
    }

    const cx = rect.left - strip.left + rect.width * 0.5;
    const cy = rect.top - strip.top + rect.height * 0.5;
    ctx.save();
    if (svgOpacity < 0.995) ctx.globalAlpha *= svgOpacity;
    ctx.fillStyle = inkColor;
    ctx.beginPath();
    ctx.arc(cx, cy, Math.min(rect.width, rect.height) * 0.34, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  const viewBoxAttr = svg.getAttribute('viewBox');
  const vbParts = viewBoxAttr ? viewBoxAttr.trim().split(/[\s,]+/).map(Number) : null;
  const hasViewBox = Boolean(vbParts && vbParts.length === 4 && vbParts[2] > 0 && vbParts[3] > 0);

  if (hasViewBox && vbParts) {
    const [vbX, vbY, vbW, vbH] = vbParts;
    const scaleX = rect.width / vbW;
    const scaleY = rect.height / vbH;
    const scale = Math.min(scaleX, scaleY);
    const offsetX = (rect.width - vbW * scale) * 0.5;
    const offsetY = (rect.height - vbH * scale) * 0.5;

    ctx.save();
    if (svgOpacity < 0.995) ctx.globalAlpha *= svgOpacity;
    ctx.translate(rect.left - strip.left + offsetX, rect.top - strip.top + offsetY);
    ctx.scale(scale, scale);
    ctx.translate(-vbX, -vbY);

    const nodes = svg.querySelectorAll<SVGElement>('rect, circle, line, polyline, polygon, path, text');
    let painted = 0;
    for (const node of nodes) {
      if (painted >= 64) break;
      const nodeStyle = window.getComputedStyle(node);
      const opacity = nodeStyle.opacity === '' ? 1 : Number(nodeStyle.opacity);
      if (nodeStyle.visibility === 'hidden' || nodeStyle.display === 'none' || opacity <= 0.02) {
        continue;
      }

      const tag = node.tagName.toLowerCase();
      const fill = nodeStyle.fill;
      const stroke = nodeStyle.stroke;
      const fillOpacity = nodeStyle.fillOpacity === '' ? 1 : Number(nodeStyle.fillOpacity);
      const strokeOpacity = nodeStyle.strokeOpacity === '' ? 1 : Number(nodeStyle.strokeOpacity);
      const hasFill = Boolean(fill && fill !== 'none' && parseCssAlpha(fill) * fillOpacity > 0.02);
      const hasStroke = Boolean(stroke && stroke !== 'none' && parseCssAlpha(stroke) * strokeOpacity > 0.02);
      if (!hasFill && !hasStroke) continue;

      painted++;
      const baseAlpha = ctx.globalAlpha;
      const strokeW = parseFloat(nodeStyle.strokeWidth) || 1;
      const dashAttr = node.getAttribute('stroke-dasharray') || nodeStyle.strokeDasharray;

      const applyStroke = () => {
        if (!hasStroke) return;
        ctx.globalAlpha = baseAlpha * opacity * strokeOpacity;
        ctx.strokeStyle = stroke;
        ctx.lineWidth = strokeW;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        if (dashAttr && dashAttr !== 'none' && typeof ctx.setLineDash === 'function') {
          const dashes = dashAttr.trim().split(/[\s,]+/).map(Number).filter((n) => Number.isFinite(n) && n >= 0);
          ctx.setLineDash(dashes);
        }
        ctx.stroke();
        if (typeof ctx.setLineDash === 'function') {
          ctx.setLineDash([]);
        }
      };

      if (tag === 'rect') {
        const x = Number(node.getAttribute('x')) || 0;
        const y = Number(node.getAttribute('y')) || 0;
        const w = Number(node.getAttribute('width')) || 0;
        const h = Number(node.getAttribute('height')) || 0;
        if (w <= 0 || h <= 0) continue;
        const rx = Number(node.getAttribute('rx')) || 0;
        drawRoundedRectPath(ctx, x, y, w, h, rx);
        if (hasFill) {
          ctx.globalAlpha = baseAlpha * opacity * fillOpacity;
          ctx.fillStyle = fill;
          ctx.fill();
        }
        applyStroke();
      } else if (tag === 'circle') {
        const cx = Number(node.getAttribute('cx')) || 0;
        const cy = Number(node.getAttribute('cy')) || 0;
        const r = Number(node.getAttribute('r')) || 0;
        if (r <= 0) continue;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        if (hasFill) {
          ctx.globalAlpha = baseAlpha * opacity * fillOpacity;
          ctx.fillStyle = fill;
          ctx.fill();
        }
        applyStroke();
      } else if (tag === 'line') {
        const x1 = Number(node.getAttribute('x1')) || 0;
        const y1 = Number(node.getAttribute('y1')) || 0;
        const x2 = Number(node.getAttribute('x2')) || 0;
        const y2 = Number(node.getAttribute('y2')) || 0;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        applyStroke();
      } else if (tag === 'polyline' || tag === 'polygon') {
        const rawPts = node.getAttribute('points')?.trim();
        if (!rawPts) continue;
        const nums = rawPts.split(/[\s,]+/).map(Number).filter(Number.isFinite);
        if (nums.length < 4) continue;
        ctx.beginPath();
        ctx.moveTo(nums[0], nums[1]);
        for (let i = 2; i + 1 < nums.length; i += 2) {
          ctx.lineTo(nums[i], nums[i + 1]);
        }
        if (tag === 'polygon') ctx.closePath();
        if (hasFill) {
          ctx.globalAlpha = baseAlpha * opacity * fillOpacity;
          ctx.fillStyle = fill;
          ctx.fill();
        }
        applyStroke();
      } else if (tag === 'path' && typeof Path2D !== 'undefined') {
        const d = node.getAttribute('d');
        if (!d) continue;
        const pathObj = getCachedPath2D(d);
        if (hasFill) {
          ctx.globalAlpha = baseAlpha * opacity * fillOpacity;
          ctx.fillStyle = fill;
          ctx.fill(pathObj);
        }
        if (hasStroke) {
          ctx.globalAlpha = baseAlpha * opacity * strokeOpacity;
          ctx.strokeStyle = stroke;
          ctx.lineWidth = strokeW;
          ctx.stroke(pathObj);
        }
      } else if (tag === 'text') {
        const label = node.textContent?.trim();
        if (!label || !hasFill) continue;
        const x = Number(node.getAttribute('x')) || 0;
        const y = Number(node.getAttribute('y')) || 0;
        const fontSize = parseFloat(nodeStyle.fontSize) || 10;
        const fontWeight = nodeStyle.fontWeight || '500';
        const anchor = node.getAttribute('text-anchor') || nodeStyle.textAnchor;
        ctx.globalAlpha = baseAlpha * opacity * fillOpacity;
        ctx.fillStyle = fill;
        ctx.font = `${fontWeight} ${fontSize}px -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif`;
        ctx.textBaseline = 'alphabetic';
        if (anchor === 'middle') {
          ctx.textAlign = 'center';
        } else if (anchor === 'end') {
          ctx.textAlign = 'right';
        } else {
          ctx.textAlign = 'left';
        }
        ctx.fillText(label, x, y);
      }

      ctx.globalAlpha = baseAlpha;
    }

    ctx.restore();
    return;
  }

  const shapes = svg.querySelectorAll<SVGGeometryElement>('rect, circle, path');
  let count = 0;
  for (const shape of shapes) {
    if (count >= 40) break;
    const sRect = shape.getBoundingClientRect();
    if (
      sRect.width <= 0 ||
      sRect.height <= 0 ||
      sRect.bottom < strip.top ||
      sRect.top > strip.top + strip.height ||
      sRect.right < strip.left ||
      sRect.left > strip.left + strip.width
    ) {
      continue;
    }
    const shapeStyle = window.getComputedStyle(shape);
    const shapeOpacity = shapeStyle.opacity === '' ? 1 : Number(shapeStyle.opacity);
    if (shapeOpacity <= 0.02) continue;
    const fill = shapeStyle.fill;
    const stroke = shapeStyle.stroke;
    const hasFill = fill && fill !== 'none' && parseCssAlpha(fill) > 0.05;
    const hasStroke = stroke && stroke !== 'none' && parseCssAlpha(stroke) > 0.05;
    if (!hasFill && !hasStroke) continue;

    count++;
    ctx.save();
    ctx.globalAlpha *= svgOpacity * shapeOpacity;
    ctx.fillStyle = hasFill ? fill : stroke;
    drawRoundedRectPath(
      ctx,
      sRect.left - strip.left,
      sRect.top - strip.top,
      sRect.width,
      sRect.height,
      Math.min(sRect.width, sRect.height) * 0.25
    );
    ctx.fill();
    ctx.restore();
  }
}

function paintTextNode(
  ctx: CanvasRenderingContext2D,
  range: Range | null,
  textNode: Text,
  parentRect: DOMRect,
  style: CSSStyleDeclaration,
  strip: StripRect,
  isDark: boolean,
  skipTextRange: boolean,
  isSoleChild: boolean
): void {
  const value = textNode.nodeValue?.trim();
  if (!value) return;

  const fontSize = parseFloat(style.fontSize) || 13;
  const fontWeight = style.fontWeight || '500';
  ctx.fillStyle = style.color || (isDark ? '#F5F6F8' : '#111318');
  ctx.font = `${fontWeight} ${fontSize}px -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", sans-serif`;
  ctx.textBaseline = 'middle';

  if (range && !skipTextRange && !isSoleChild) {
    try {
      range.selectNodeContents(textNode);
      const tRect = range.getBoundingClientRect();
      if (tRect.width > 0 && tRect.height > 0) {
        if (
          tRect.bottom < strip.top ||
          tRect.top > strip.top + strip.height ||
          tRect.right < strip.left ||
          tRect.left > strip.left + strip.width
        ) {
          return;
        }
        ctx.textAlign = 'left';
        ctx.fillText(value, tRect.left - strip.left, tRect.top - strip.top + tRect.height * 0.5, tRect.width + 2);
        return;
      }
    } catch {
      void 0;
    }
  }

  const x = parentRect.left - strip.left;
  const y = parentRect.top - strip.top;
  const padLeft = parseFloat(style.paddingLeft) || 0;
  const padRight = parseFloat(style.paddingRight) || 0;
  const textAlign = style.textAlign;
  const justify = style.display.includes('flex') ? style.justifyContent : '';

  let textX = x + padLeft;
  if (textAlign === 'right' || textAlign === 'end' || justify === 'flex-end' || justify === 'end') {
    ctx.textAlign = 'right';
    textX = x + parentRect.width - padRight;
  } else if (textAlign === 'center' || justify === 'center') {
    ctx.textAlign = 'center';
    textX = x + parentRect.width * 0.5;
  } else {
    ctx.textAlign = 'left';
  }
  ctx.fillText(value, textX, y + parentRect.height * 0.5, Math.max(10, parentRect.width - padLeft - padRight));
}

export function paintBackdropStrip(
  canvas: HTMLCanvasElement,
  ctx: CanvasRenderingContext2D,
  strip: StripRect,
  isDark: boolean,
  excludeEl: HTMLElement | null,
  opts?: BackdropPaintOptions
): BackdropSampleResult {
  const proxyScale = getBackdropProxyScale();
  const pixelW = Math.max(2, Math.round(strip.width * proxyScale));
  const pixelH = Math.max(2, Math.round(strip.height * proxyScale));
  const skipTextRange = Boolean(opts?.skipTextRange);

  const isIncremental =
    opts?.dirtyViewportTop !== undefined &&
    opts?.dirtyViewportBottom !== undefined &&
    canvas.width === pixelW &&
    canvas.height === pixelH;

  if (!isIncremental && (canvas.width !== pixelW || canvas.height !== pixelH)) {
    canvas.width = pixelW;
    canvas.height = pixelH;
  }

  const activeTop = isIncremental
    ? Math.max(strip.top, opts.dirtyViewportTop!)
    : strip.top;
  const activeBottom = isIncremental
    ? Math.min(strip.top + strip.height, opts.dirtyViewportBottom!)
    : strip.top + strip.height;

  if (isIncremental && activeBottom <= activeTop) {
    return { luma: isDark ? 0.1 : 0.92 };
  }

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  if (isIncremental) {
    const clipY = Math.max(0, Math.floor((activeTop - strip.top) * proxyScale));
    const clipBottom = Math.min(pixelH, Math.ceil((activeBottom - strip.top) * proxyScale));
    const clipH = Math.max(0, clipBottom - clipY);
    if (clipH <= 0) {
      ctx.restore();
      return { luma: isDark ? 0.1 : 0.92 };
    }
    ctx.beginPath();
    ctx.rect(0, clipY, pixelW, clipH);
    ctx.clip();
    ctx.clearRect(0, clipY, pixelW, clipH);
  } else {
    ctx.clearRect(0, 0, pixelW, pixelH);
  }
  ctx.scale(proxyScale, proxyScale);

  paintModernViewportBackground(ctx, strip, isDark);

  const root =
    opts?.scrollRoot && opts.scrollRoot.isConnected
      ? opts.scrollRoot
      : findVisibleScrollRoot(strip, excludeEl);
  if (!sharedTextRange && typeof document !== 'undefined' && typeof document.createRange === 'function') {
    sharedTextRange = document.createRange();
  }
  const textRange = sharedTextRange;

  if (root && typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const stripRight = strip.left + strip.width;
    let visited = 0;
    let walked = 0;

    const walk = (el: Element): void => {
      if (visited >= MAX_TRAVERSE_NODES || walked >= MAX_RAW_WALK) return;
      if (excludeEl && (el === excludeEl || excludeEl.contains(el))) return;
      if (
        el.id === 'dock-shell' ||
        el.classList.contains('floating-action-dock') ||
        el.getAttribute('aria-hidden') === 'true'
      ) {
        return;
      }

      const isScrollRoot = el === root;
      const rect = el.getBoundingClientRect();
      // Scroll containers have viewport-clipped getBoundingClientRect() height while their
      // children extend far beyond the viewport; never vertically cull the scroll root itself
      // so offscreen Ring Buffer slices above/below the viewport paint all scrolled content.
      if (
        rect.width <= 0 ||
        rect.height <= 0 ||
        (!isScrollRoot && (rect.bottom < activeTop || rect.top > activeBottom)) ||
        rect.right < strip.left ||
        rect.left > stripRight
      ) {
        return;
      }

      walked++;

      if (el instanceof SVGSVGElement) {
        visited++;
        paintSvgElement(ctx, el, strip);
        return;
      }

      if (el instanceof HTMLElement) {
        const style = window.getComputedStyle(el);
        const opacity = style.opacity === '' ? 1 : Number(style.opacity);
        if (style.visibility === 'hidden' || style.display === 'none' || opacity <= 0.02) {
          return;
        }

        const x = rect.left - strip.left;
        const y = rect.top - strip.top;
        const bgColor = style.backgroundColor;
        const bgAlpha =
          bgColor === 'rgba(0, 0, 0, 0)' || bgColor === 'transparent' ? 0 : parseCssAlpha(bgColor);
        const isImg = el instanceof HTMLImageElement && el.complete && el.naturalWidth > 0;
        const hasChildren = el.childElementCount > 0;
        const rawBorderBottomW = hasChildren ? style.borderBottomWidth : '0px';
        const borderBottomW = rawBorderBottomW !== '0px' ? parseFloat(rawBorderBottomW) || 0 : 0;
        const hasVisibleBorder =
          borderBottomW > 0 && parseCssAlpha(style.borderBottomColor) > 0.02;
        const isSoleTextChild = !hasChildren && el.childNodes.length === 1;
        let hasDirectText = false;
        for (let n = el.firstChild; n; n = n.nextSibling) {
          if (n.nodeType === Node.TEXT_NODE && n.nodeValue?.trim()) {
            hasDirectText = true;
            break;
          }
        }
        if (bgAlpha > 0.02 || isImg || hasVisibleBorder || hasDirectText) {
          visited++;
        }
        const radius = bgAlpha > 0.02 || isImg ? parseFloat(style.borderTopLeftRadius) || 0 : 0;
        const shouldClip = isImg;

        const needsState = opacity < 0.995 || shouldClip;
        if (needsState) {
          ctx.save();
          if (opacity < 0.995) {
            ctx.globalAlpha *= opacity;
          }
        }

        if (shouldClip) {
          drawRoundedRectPath(ctx, x, y, rect.width, rect.height, radius);
          if (bgAlpha > 0.02) {
            ctx.fillStyle = bgColor;
            ctx.fill();
          }
          if (typeof ctx.clip === 'function') {
            ctx.clip();
          }
        } else if (bgAlpha > 0.02) {
          ctx.fillStyle = bgColor;
          drawRoundedRectPath(ctx, x, y, rect.width, rect.height, radius);
          ctx.fill();
          if (hasChildren && rect.width > 120 && style.boxShadow && style.boxShadow !== 'none') {
            ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(17, 19, 24, 0.07)';
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        }

        if (isImg) {
          try {
            ctx.drawImage(el, x, y, rect.width, rect.height);
          } catch {
            void 0;
          }
        }

        if (hasVisibleBorder) {
          ctx.fillStyle = style.borderBottomColor;
          ctx.fillRect(x, y + rect.height - borderBottomW, rect.width, borderBottomW);
        }

        for (let node = el.firstChild; node; node = node.nextSibling) {
          if (node.nodeType === Node.TEXT_NODE) {
            paintTextNode(
              ctx,
              textRange,
              node as Text,
              rect,
              style,
              strip,
              isDark,
              skipTextRange,
              isSoleTextChild
            );
          } else if (node instanceof Element) {
            walk(node);
            if (visited >= MAX_TRAVERSE_NODES || walked >= MAX_RAW_WALK) break;
          }
        }

        if (needsState) {
          ctx.restore();
        }
        return;
      }

      for (let child = el.firstElementChild; child; child = child.nextElementSibling) {
        walk(child);
        if (visited >= MAX_TRAVERSE_NODES || walked >= MAX_RAW_WALK) break;
      }
    };

    walk(root);
  }

  ctx.restore();
  return { luma: isDark ? 0.1 : 0.92 };
}
