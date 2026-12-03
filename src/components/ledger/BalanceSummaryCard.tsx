import React from 'react';
import { PencilSimpleIcon as Pencil } from '@phosphor-icons/react';
import { centsToYuan } from '../../domain/finance/balanceCalculator';
import type { MonthSummary } from '../../domain/finance/balanceCalculator';
import type { FutureCashflowOverview } from '../../domain/finance/plannedTransaction';
import { cn } from '../../utils/cn';
import { PaperSummaryCard } from '../ui/PaperSummaryCard';
import { PaperButton } from '../ui/PaperButton';
import { PaperIconButton } from '../ui/PaperIconButton';

export interface BalanceSummaryCardProps {
  summary: MonthSummary;
  monthStr?: string;
  isBudgetEnabled?: boolean;
  monthlyBudgetCents?: number | null;
  cashflowOverview?: FutureCashflowOverview | null;
  isCurrentOrFutureMonth?: boolean;
  onJumpToMonth?: (month: string) => void;
  onEditBudget?: () => void;
  className?: string;
}

export const BalanceSummaryCard: React.FC<BalanceSummaryCardProps> = ({
  summary,
  isBudgetEnabled = false,
  monthlyBudgetCents,
  cashflowOverview,
  isCurrentOrFutureMonth = true,
  onJumpToMonth,
  onEditBudget,
  className,
}) => {
  const isSurplus = summary.netBalance >= 0;
  const plannedExpense = summary.plannedExpense ?? 0;
  const hasBudget = typeof monthlyBudgetCents === 'number' && monthlyBudgetCents > 0;
  const committedExpense = summary.totalExpense + plannedExpense;
  const budgetRemaining = hasBudget ? monthlyBudgetCents - committedExpense : 0;
  const isOverBudget = hasBudget && budgetRemaining < 0;
  const isPostedOverBudget = hasBudget && summary.totalExpense > monthlyBudgetCents;
  const budgetPercent = hasBudget
    ? Math.min(100, Math.round((summary.totalExpense / monthlyBudgetCents) * 100))
    : 0;
  const plannedBudgetPercent =
    hasBudget && plannedExpense > 0
      ? Math.min(100 - budgetPercent, Math.round((plannedExpense / monthlyBudgetCents) * 100))
      : 0;
  const showCashflowFooter =
    Boolean(cashflowOverview?.hasPlannedTransactions) && isCurrentOrFutureMonth;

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

      {hasBudget && (
        <div className="mt-2.5 space-y-1.5 border-t border-dashed border-(--rule-hairline)/70 pt-2 font-mono text-[11px] tabular-nums">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1">
              <span className="truncate text-(--ink-tertiary)">
                月预算 ¥{centsToYuan(monthlyBudgetCents)}
                {plannedExpense > 0 ? ` · 待入账 ¥${centsToYuan(plannedExpense)}` : ''}
              </span>
              {onEditBudget && (
                <PaperIconButton
                  variant="ghost"
                  size="sm"
                  icon={Pencil}
                  onClick={onEditBudget}
                  title="调整预算"
                  aria-label="调整预算"
                  className="size-5 shrink-0 text-(--ink-tertiary) hover:text-(--ink-primary)"
                />
              )}
            </div>
            <span
              className={cn(
                'shrink-0 font-semibold',
                isOverBudget ? 'text-(--color-expense)' : 'text-(--ink-primary)'
              )}
            >
              {isOverBudget
                ? `超支 ¥${centsToYuan(Math.abs(budgetRemaining))}`
                : `剩余 ¥${centsToYuan(budgetRemaining)}`}
            </span>
          </div>
          <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-(--paper-sunken)">
            <div
              className={cn(
                'h-full transition-all duration-300',
                plannedBudgetPercent > 0 ? 'rounded-l-full' : 'rounded-full',
                isPostedOverBudget || (isOverBudget && plannedBudgetPercent === 0)
                  ? 'bg-(--color-expense)'
                  : 'bg-(--color-accent)'
              )}
              style={{ width: `${budgetPercent}%` }}
            />
            {plannedBudgetPercent > 0 && (
              <div
                className={cn(
                  'h-full rounded-r-full transition-all duration-300',
                  isOverBudget ? 'bg-(--color-expense)/45' : 'bg-(--color-accent)/35'
                )}
                style={{ width: `${plannedBudgetPercent}%` }}
              />
            )}
          </div>
        </div>
      )}

      {!hasBudget && isBudgetEnabled && onEditBudget && (
        <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-dashed border-(--rule-hairline)/70 pt-2 font-mono text-[11px]">
          <span className="text-(--ink-tertiary)">
            {plannedExpense > 0 ? `月预算 · 未设置（本月待入账 ¥${centsToYuan(plannedExpense)}）` : '月预算 · 未设置'}
          </span>
          <PaperButton variant="ghost" size="xs" onClick={onEditBudget}>
            设置
          </PaperButton>
        </div>
      )}

      {!hasBudget && !isBudgetEnabled && plannedExpense > 0 && (
        <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-dashed border-(--rule-hairline)/70 pt-2 font-mono text-[11px] tabular-nums">
          <span className="text-(--ink-tertiary)">本月待入账</span>
          <span className="font-semibold text-(--color-accent)">
            ¥{centsToYuan(plannedExpense)}
          </span>
        </div>
      )}

      {showCashflowFooter && cashflowOverview && (
        <div className="mt-2 flex items-center justify-between gap-2 border-t border-dashed border-(--rule-hairline)/70 pt-2 font-mono text-[11px] tabular-nums">
          <div className="min-w-0 truncate">
            {cashflowOverview.nextMonthPlannedExpense > 0 && onJumpToMonth && (
              <PaperButton
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => onJumpToMonth(cashflowOverview.nextMonthKey)}
                className="h-auto p-0 font-mono text-[11px] font-normal text-(--ink-tertiary) hover:bg-transparent hover:text-(--ink-primary)"
              >
                下月计划 ¥{centsToYuan(cashflowOverview.nextMonthPlannedExpense)} ›
              </PaperButton>
            )}
            {cashflowOverview.nextMonthPlannedExpense > 0 && !onJumpToMonth && (
              <span className="truncate text-(--ink-tertiary)">
                下月计划 ¥{centsToYuan(cashflowOverview.nextMonthPlannedExpense)}
              </span>
            )}
            {cashflowOverview.nextMonthPlannedExpense === 0 &&
              cashflowOverview.rolling30dPlannedExpense > 0 && (
                <span className="truncate text-(--ink-tertiary)">
                  30天待付 ¥{centsToYuan(cashflowOverview.rolling30dPlannedExpense)}
                </span>
              )}
          </div>
          <span
            className={cn(
              'shrink-0 font-semibold',
              cashflowOverview.safeToSpendCents < 0 ? 'text-(--color-expense)' : 'text-(--ink-primary)'
            )}
          >
            安全垫 ¥{centsToYuan(cashflowOverview.safeToSpendCents)}
          </span>
        </div>
      )}
    </PaperSummaryCard>
  );
};

export default BalanceSummaryCard;
