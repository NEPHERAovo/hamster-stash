import React from 'react';
import { centsToYuan } from '../../domain/finance/balanceCalculator';
import type { MonthSummary } from '../../domain/finance/balanceCalculator';
import { cn } from '../../utils/cn';
import { PaperSummaryCard } from '../ui/PaperSummaryCard';
import { PaperButton } from '../ui/PaperButton';

export interface BalanceSummaryCardProps {
  summary: MonthSummary;
  monthStr?: string;
  isBudgetEnabled?: boolean;
  monthlyBudgetCents?: number | null;
  onEditBudget?: () => void;
  className?: string;
}

export const BalanceSummaryCard: React.FC<BalanceSummaryCardProps> = ({
  summary,
  isBudgetEnabled = false,
  monthlyBudgetCents,
  onEditBudget,
  className,
}) => {
  const isSurplus = summary.netBalance >= 0;
  const hasBudget = typeof monthlyBudgetCents === 'number' && monthlyBudgetCents > 0;
  const budgetRemaining = hasBudget ? monthlyBudgetCents - summary.totalExpense : 0;
  const isOverBudget = hasBudget && budgetRemaining < 0;
  const budgetPercent = hasBudget
    ? Math.min(100, Math.round((summary.totalExpense / monthlyBudgetCents) * 100))
    : 0;

  const budgetContent = hasBudget ? (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-(--ink-tertiary)">
          月预算 ¥{centsToYuan(monthlyBudgetCents)}
        </span>
        <span
          className={cn(
            'font-semibold',
            isOverBudget ? 'text-(--color-expense)' : 'text-(--ink-primary)'
          )}
        >
          {isOverBudget
            ? `超支 ¥${centsToYuan(Math.abs(budgetRemaining))}`
            : `剩余 ¥${centsToYuan(budgetRemaining)}`}
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-(--paper-sunken)">
        <div
          className={cn(
            'h-full rounded-full transition-all duration-300',
            isOverBudget ? 'bg-(--color-expense)' : 'bg-(--color-accent)'
          )}
          style={{ width: `${budgetPercent}%` }}
        />
      </div>
    </>
  ) : null;

  return (
    <PaperSummaryCard
      tapeClassName="-top-2"
      className={cn('mx-4 mt-3.5 p-4 sm:p-5', className)}
    >
      <div className="mb-1 flex items-center justify-between">
        <span className="font-mono text-[11px] font-medium text-(--ink-tertiary)">本月支出</span>
        <span
          className={cn(
            'real-stamp',
            isSurplus ? 'stamp-income text-(--color-income)' : 'stamp-expense text-(--color-expense)'
          )}
        >
          {isSurplus ? '盈余' : '超支'}
        </span>
      </div>

      <div className="mb-2.5 font-mono text-2xl leading-tight font-bold tracking-tight text-(--ink-solid) tabular-nums sm:text-3xl">
        ¥ {centsToYuan(summary.totalExpense)}
      </div>

      <div className="summary-card-divider flex items-center border-(--rule-strong) pt-2 font-mono text-[11px] tabular-nums rule-dashed-t">
        <div className="flex items-end gap-1 leading-none">
          <span className="text-[10px] text-(--ink-tertiary)">收入</span>
          <span className="font-semibold text-(--color-income)">
            +{centsToYuan(summary.totalIncome)}
          </span>
        </div>

        <span className="px-2 text-xs leading-none text-(--ink-faint) select-none">–</span>

        <div className="flex items-end gap-1 leading-none">
          <span className="text-[10px] text-(--ink-tertiary)">支出</span>
          <span className="font-semibold text-(--color-expense)">
            {centsToYuan(summary.totalExpense)}
          </span>
        </div>

        <span className="px-2 text-xs leading-none text-(--ink-faint) select-none">=</span>

        <div className="flex items-end gap-1 leading-none">
          <span className="text-[10px] text-(--ink-tertiary)">结余</span>
          <span className={cn('font-bold', isSurplus ? 'text-(--color-income)' : 'text-(--color-expense)')}>
            {isSurplus ? '+' : ''}{centsToYuan(summary.netBalance)}
          </span>
        </div>
      </div>

      {hasBudget && onEditBudget && (
        <PaperButton
          variant="ghost"
          size="flush"
          fullWidth
          onClick={onEditBudget}
          className="mt-2.5 flex-col items-stretch gap-1.5 rounded-none border-t border-dashed border-(--rule-hairline)/70 px-0 pt-2 pb-0 text-left font-mono text-[11px] font-normal tabular-nums hover:bg-transparent hover:opacity-80"
        >
          {budgetContent}
        </PaperButton>
      )}

      {hasBudget && !onEditBudget && (
        <div className="mt-2.5 space-y-1.5 border-t border-dashed border-(--rule-hairline)/70 pt-2 font-mono text-[11px] tabular-nums">
          {budgetContent}
        </div>
      )}

      {!hasBudget && isBudgetEnabled && onEditBudget && (
        <PaperButton
          variant="ghost"
          size="flush"
          fullWidth
          onClick={onEditBudget}
          className="mt-2.5 justify-between rounded-none border-t border-dashed border-(--rule-hairline)/70 px-0 pt-2 pb-0 font-mono text-[11px] font-normal text-(--ink-tertiary) hover:bg-transparent hover:text-(--ink-primary)"
        >
          <span>月预算</span>
          <span>点击设置</span>
        </PaperButton>
      )}
    </PaperSummaryCard>
  );
};

export default BalanceSummaryCard;
