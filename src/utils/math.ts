export function evaluateArithmetic(expr: string): number {
  if (!expr || !expr.trim()) return 0;

  const normalized = expr
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/[^\d.+\-*/() ]/g, '')
    .trim();

  if (!normalized) return 0;

  const safeExpr = normalized.replace(/[+\-*/]+$/, '').trim();
  if (!safeExpr) return 0;

  const len = safeExpr.length;
  let pos = 0;

  const skipSpaces = () => {
    while (pos < len && safeExpr.charCodeAt(pos) === 32) pos++;
  };

  const parseExpression = (): number => {
    let left = parseTerm();
    for (;;) {
      skipSpaces();
      if (pos >= len) break;
      const ch = safeExpr.charCodeAt(pos);
      if (ch === 43) {
        pos++;
        left += parseTerm();
      } else if (ch === 45) {
        pos++;
        left -= parseTerm();
      } else {
        break;
      }
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parseFactor();
    for (;;) {
      skipSpaces();
      if (pos >= len) break;
      const ch = safeExpr.charCodeAt(pos);
      if (ch === 42) {
        pos++;
        left *= parseFactor();
      } else if (ch === 47) {
        pos++;
        left /= parseFactor();
      } else {
        break;
      }
    }
    return left;
  };

  const parseFactor = (): number => {
    skipSpaces();
    if (pos >= len) return NaN;
    const ch = safeExpr.charCodeAt(pos);
    if (ch === 43) {
      pos++;
      return parseFactor();
    }
    if (ch === 45) {
      pos++;
      return -parseFactor();
    }
    if (ch === 40) {
      pos++;
      const inner = parseExpression();
      skipSpaces();
      if (pos >= len || safeExpr.charCodeAt(pos) !== 41) return NaN;
      pos++;
      return inner;
    }
    const start = pos;
    let hasDot = false;
    let hasDigit = false;
    while (pos < len) {
      const c = safeExpr.charCodeAt(pos);
      if (c >= 48 && c <= 57) {
        hasDigit = true;
        pos++;
      } else if (c === 46 && !hasDot) {
        hasDot = true;
        pos++;
      } else {
        break;
      }
    }
    if (!hasDigit) return NaN;
    return Number(safeExpr.slice(start, pos));
  };

  const val = parseExpression();
  skipSpaces();
  if (pos !== len || !Number.isFinite(val)) {
    return 0;
  }
  return Math.max(0, val);
}
