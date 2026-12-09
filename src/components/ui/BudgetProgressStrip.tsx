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
  const usedPercent = Math.min(100, Math.round((expenseCents / budgetCents) * 100));
  const plannedPercent =
    plannedExpenseCents > 0
      ? Math.min(100 - usedPercent, Math.round((plannedExpenseCents / budgetCents) * 100))
      : 0;

  return (
    <div className={cn('space-y-1.5 font-mono text-[11px] tabular-nums', className)}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1">
          <span className="truncate text-(--ink-tertiary)">
            月预算 ¥{centsToYuan(budgetCents)}
            {showUsedPercent ? ` · 已用 ${usedPercent}%` : ''}
            {plannedExpenseCents > 0 ? ` · 待入账 ¥${centsToYuan(plannedExpenseCents)}` : ''}
          </span>
          {onEdit && (
            <PaperIconButton
              variant="ghost"
              size="sm"
              icon={Pencil}
              onClick={onEdit}
              title="调整预算"
              aria-label="调整预算"
              className="size-5 shrink-0 text-(--ink-tertiary) hover:text-(--ink-primary)"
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
            'h-full transition-all duration-300',
            plannedPercent > 0 ? 'rounded-l-full' : 'rounded-full',
            isPostedOver || (isOver && plannedPercent === 0)
              ? 'bg-(--color-expense)'
              : 'bg-(--color-accent)'
          )}
          style={{ width: `${usedPercent}%` }}
        />
        {plannedPercent > 0 && (
          <div
            className={cn(
              'h-full rounded-r-full transition-all duration-300',
              isOver ? 'bg-(--color-expense)/45' : 'bg-(--ink-faint)/50'
            )}
            style={{ width: `${plannedPercent}%` }}
          />
        )}
      </div>
    </div>
  );
};

export default BudgetProgressStrip;
