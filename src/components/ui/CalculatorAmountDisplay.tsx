import React from 'react';
import { cn } from '../../utils/cn';

export interface CalculatorAmountDisplayProps {
  expr: string;
  hasOperator: boolean;
  evaluatedVal: number;
  label?: string;
  symbol?: string;
  symbolClassName?: string;
  className?: string;
}

export const CalculatorAmountDisplay: React.FC<CalculatorAmountDisplayProps> = ({
  expr,
  hasOperator,
  evaluatedVal,
  label,
  symbol = '¥',
  symbolClassName,
  className,
}) => {
  const amountSizeClass = (() => {
    if (expr.length > 16) return 'text-xl sm:text-2xl';
    if (expr.length > 11) return 'text-2xl sm:text-3xl';
    return 'text-3xl sm:text-4xl';
  })();

  return (
    <div className={cn('border-y border-dashed border-(--rule-hairline) px-4 py-2', className)}>
      <div className="flex h-4 items-center justify-end gap-1 font-mono text-xs text-(--ink-tertiary) tabular-nums">
        {hasOperator && (
          <>
            <span className="min-w-0 truncate">{expr}</span>
            <span className="shrink-0 text-(--ink-faint)">=</span>
            <span className="shrink-0 font-semibold text-(--ink-primary)">
              {symbol} {evaluatedVal.toFixed(2)}
            </span>
          </>
        )}
      </div>

      <div className="flex items-baseline justify-between gap-3">
        {label && (
          <span className="shrink-0 font-mono text-xs text-(--ink-tertiary)">{label}</span>
        )}
        <div className="ml-auto flex min-w-0 items-baseline justify-end gap-1">
          <span
            className={cn(
              'shrink-0 font-mono text-lg font-bold select-none',
              symbolClassName || 'text-(--ink-tertiary)'
            )}
          >
            {symbol}
          </span>
          <span
            className={cn(
              'no-scrollbar overflow-x-auto font-mono font-bold tracking-tight whitespace-nowrap text-(--ink-primary) tabular-nums',
              amountSizeClass
            )}
          >
            {expr}
          </span>
          <span className="ml-0.5 inline-block h-7 w-0.5 shrink-0 animate-pulse bg-(--ink-secondary)" />
        </div>
      </div>
    </div>
  );
};

export default CalculatorAmountDisplay;
