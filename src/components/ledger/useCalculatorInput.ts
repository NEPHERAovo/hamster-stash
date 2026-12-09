import { useCallback, useMemo, useRef, useState } from 'react';
import { evaluateArithmetic } from '../../utils/math';
import { triggerHaptic } from '../../utils/haptics';

export { triggerHaptic };

export function useCalculatorInput(initialExpr = '0') {
  const [expr, setExprState] = useState(initialExpr);
  const exprRef = useRef(initialExpr);

  const setExpr = useCallback((next: string | ((prev: string) => string)) => {
    if (typeof next === 'function') {
      const computed = next(exprRef.current);
      exprRef.current = computed;
      setExprState(computed);
    } else {
      exprRef.current = next;
      setExprState(next);
    }
  }, []);

  const getLatestExpr = useCallback(() => exprRef.current, []);

  const hasOperator = useMemo(() => /[+\-×÷*/]/.test(expr), [expr]);
  const trailingOperator = useMemo<'+' | '-' | '×' | '÷' | null>(() => {
    const trimmed = expr.trim();
    if (trimmed.endsWith('+')) return '+';
    if (trimmed.endsWith('-')) return '-';
    if (trimmed.endsWith('×') || trimmed.endsWith('*')) return '×';
    if (trimmed.endsWith('÷') || trimmed.endsWith('/')) return '÷';
    return null;
  }, [expr]);
  const evaluatedVal = useMemo(() => evaluateArithmetic(expr), [expr]);

  const handleDigit = useCallback((digit: string) => {
    triggerHaptic('tap');
    setExpr((prev) => {
      if (prev === '0' && digit !== '.') return digit;
      if (digit === '.') {
        const segs = prev.split(/[+\-×÷*/]/);
        const curSeg = segs[segs.length - 1] || '';
        if (curSeg.includes('.')) return prev;
      }
      return prev + digit;
    });
  }, [setExpr]);

  const handleOperator = useCallback((op: '+' | '-' | '×' | '÷' | 'add-mul' | 'sub-div') => {
    triggerHaptic('tap');
    setExpr((prev) => {
      const trimmed = prev.trim();
      if (trimmed === '' || trimmed === '0') return '0';

      if (op === 'add-mul') {
        if (trimmed.endsWith('+')) return trimmed.slice(0, -1).trim() + ' × ';
        if (trimmed.endsWith('×') || trimmed.endsWith('*')) return trimmed.slice(0, -1).trim() + ' + ';
        if (/[+\-×÷*/]$/.test(trimmed)) return trimmed.slice(0, -1).trim() + ' + ';
        return `${trimmed} + `;
      }

      if (op === 'sub-div') {
        if (trimmed.endsWith('-')) return trimmed.slice(0, -1).trim() + ' ÷ ';
        if (trimmed.endsWith('÷') || trimmed.endsWith('/')) return trimmed.slice(0, -1).trim() + ' - ';
        if (/[+\-×÷*/]$/.test(trimmed)) return trimmed.slice(0, -1).trim() + ' - ';
        return `${trimmed} - `;
      }

      if (op === '+') {
        if (trimmed.endsWith('+')) return trimmed.slice(0, -1).trim() + ' × ';
        if (/[+\-×÷*/]$/.test(trimmed)) return trimmed.slice(0, -1).trim() + ' + ';
        return `${trimmed} + `;
      }

      if (op === '-') {
        if (trimmed.endsWith('-')) return trimmed.slice(0, -1).trim() + ' ÷ ';
        if (/[+\-×÷*/]$/.test(trimmed)) return trimmed.slice(0, -1).trim() + ' - ';
        return `${trimmed} - `;
      }

      if (op === '×') {
        if (/[+\-×÷*/]$/.test(trimmed)) return trimmed.slice(0, -1).trim() + ' × ';
        return `${trimmed} × `;
      }

      if (op === '÷') {
        if (/[+\-×÷*/]$/.test(trimmed)) return trimmed.slice(0, -1).trim() + ' ÷ ';
        return `${trimmed} ÷ `;
      }

      return prev;
    });
  }, [setExpr]);

  const handleBackspace = useCallback(() => {
    triggerHaptic('tap');
    setExpr((prev) => {
      const trimmed = prev.trim();
      if (trimmed.length <= 1) return '0';
      if (/[+\-×÷*/]$/.test(trimmed)) return trimmed.slice(0, -1).trim();
      return trimmed.slice(0, -1);
    });
  }, [setExpr]);

  const handleEqual = useCallback(() => {
    triggerHaptic('confirm');
    setExpr((prev) => {
      const result = evaluateArithmetic(prev);
      const cleanNum = Math.round(result * 100) / 100;
      return String(cleanNum);
    });
  }, [setExpr]);

  const handleClear = useCallback(() => {
    triggerHaptic('medium');
    setExpr('0');
  }, [setExpr]);

  return {
    expr,
    setExpr,
    getLatestExpr,
    hasOperator,
    trailingOperator,
    evaluatedVal,
    handleDigit,
    handleOperator,
    handleBackspace,
    handleEqual,
    handleClear,
  };
}
