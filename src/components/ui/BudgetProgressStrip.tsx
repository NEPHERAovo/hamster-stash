import React from 'react';
import { PencilSimpleIcon as Pencil } from '@phosphor-icons/react';
import { centsToYuan } from '../../domain/finance/balanceCalculator';
import { cn } from '../../utils/cn';
import { PaperIconButton } from './PaperIconButton';

export interface BudgetProgressStripProps {
  budgetCents: number;
  expenseCents: number;
  plannedExpenseCents?: number;
  showUsedPercent?: boolean;
  onEdit?: () => void;
  className?: string;
}

export const BudgetProgressStrip: React.FC<BudgetProgressStripProps> = ({
  budgetCents,
  expenseCents,
  plannedExpenseCents = 0,
  showUsedPercent = false,
  onEdit,
  className,
}) => {
  const committed = expenseCents + plannedExpenseCents;
  const remaining = budgetCents - committed;
  const isOver = remaining < 0;
  const isPostedOver = expenseCents > budgetCents;
  const rawUsedPercent = Math.round((expenseCents / budgetCents) * 100);
  const barUsedPercent = Math.min(100, rawUsedPercent);
  const plannedPercent =
    plannedExpenseCents > 0
      ? Math.min(100 - barUsedPercent, Math.round((plannedExpenseCents / budgetCents) * 100))
      : 0;

  return (
    <div className={cn('space-y-1.5 font-mono text-[11px] tabular-nums', className)}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1">
          <span className="truncate text-(--ink-tertiary)">
            月预算 ¥{centsToYuan(budgetCents)}
            {showUsedPercent ? ` · 已用 ${rawUsedPercent}%` : ''}
          </span>
          {onEdit && (
            <PaperIconButton
              variant="ghost"
              size="sm"
              icon={Pencil}
              onClick={onEdit}
              title="调整预算"
              aria-label="调整预算"
              className="size-6 shrink-0 text-(--ink-tertiary) hover:text-(--ink-primary)"
            />
          )}
        </div>
        <span
          className={cn(
            'shrink-0 font-semibold',
            isOver ? 'text-(--color-expense)' : 'text-(--ink-primary)'
          )}
        >
          {isOver ? `超支 ¥${centsToYuan(Math.abs(remaining))}` : `剩余 ¥${centsToYuan(remaining)}`}
        </span>
      </div>
      <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-(--paper-sunken)">
        <div
          className={cn(
            'h-full transition-[width] duration-300',
            plannedPercent > 0 ? 'rounded-l-full' : 'rounded-full',
            isPostedOver || (isOver && plannedPercent === 0)
              ? 'bg-(--color-expense)'
              : 'bg-(--color-accent)'
          )}
          style={{ width: `${barUsedPercent}%` }}
        />
        {plannedPercent > 0 && (
          <div
            className={cn(
              'h-full rounded-r-full transition-[width] duration-300',
              isOver ? 'bg-(--color-expense)/45' : 'bg-(--ink-faint)/50'
            )}
            style={{ width: `${plannedPercent}%` }}
          />
        )}
      </div>
      {plannedExpenseCents > 0 && (
        <div className="flex items-center gap-1.5 text-[10px] text-(--ink-tertiary)">
          <span
            className={cn(
              'inline-block size-1.5 shrink-0 rounded-full',
              isOver ? 'bg-(--color-expense)/55' : 'bg-(--ink-faint)/70'
            )}
          />
          <span>含待入账 ¥{centsToYuan(plannedExpenseCents)}</span>
        </div>
      )}
    </div>
  );
};

export default BudgetProgressStrip;
