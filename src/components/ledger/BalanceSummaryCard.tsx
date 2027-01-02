import React from 'react';
import { CaretRightIcon as CaretRight } from '@phosphor-icons/react';
import { centsToYuan } from '../../domain/finance/balanceCalculator';
import type { MonthSummary } from '../../domain/finance/balanceCalculator';
import type { FutureCashflowOverview } from '../../domain/finance/plannedTransaction';
import { currentYearMonth } from '../../utils/date';
import { cn } from '../../utils/cn';
import { PaperSummaryCard } from '../ui/PaperSummaryCard';
import { PaperButton } from '../ui/PaperButton';
import { BudgetProgressStrip } from '../ui/BudgetProgressStrip';

export interface BalanceSummaryCardProps {
  summary: MonthSummary;
  monthStr?: string;
  periodDirection?: 'prev' | 'next' | null;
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
  monthStr,
  periodDirection = null,
  isBudgetEnabled = false,
  monthlyBudgetCents,
  cashflowOverview,
  isCurrentOrFutureMonth = true,
  onJumpToMonth,
  onEditBudget,
  className,
}) => {
  const isSurplus = summary.netBalance >= 0;
  const hasMonthlyActivity = summary.totalIncome > 0 || summary.totalExpense > 0;
  const plannedExpense = summary.plannedExpense ?? 0;
  const hasBudget = typeof monthlyBudgetCents === 'number' && monthlyBudgetCents > 0;
  const showNextMonthPlanned =
    Boolean(cashflowOverview?.hasPlannedTransactions) &&
    isCurrentOrFutureMonth &&
    (cashflowOverview?.nextMonthPlannedExpense ?? 0) > 0;

  let expensePeriodLabel = '本月支出';
  if (monthStr && monthStr !== currentYearMonth()) {
    const parsedMonth = Number(monthStr.split('-')[1]);
    if (Number.isFinite(parsedMonth) && parsedMonth >= 1 && parsedMonth <= 12) {
      expensePeriodLabel = `${parsedMonth}月支出`;
    }
  }

  return (
    <PaperSummaryCard
      tapeClassName="-top-2"
      className={cn('mx-4 mt-3.5 p-4 sm:p-5', className)}
    >
      <div className="mb-1 flex items-center justify-between">
        <span className="font-mono text-[11px] font-medium text-(--ink-tertiary)">{expensePeriodLabel}</span>
        {hasMonthlyActivity && (
          <span
            className={cn(
              'real-stamp',
              isSurplus ? 'stamp-income text-(--color-income)' : 'stamp-expense text-(--color-expense)'
            )}
          >
            {isSurplus ? '盈余' : '净流出'}
          </span>
        )}
      </div>

      <div
        key={periodDirection ? monthStr : undefined}
        className={periodDirection ? 'period-fade-in' : undefined}
      >
        <div className="summary-hero-amount mb-2.5 font-mono text-2xl leading-tight font-bold tracking-tight text-(--ink-solid) tabular-nums sm:text-3xl">
          ¥ {centsToYuan(summary.totalExpense)}
        </div>

        <div className="summary-card-divider flex flex-wrap items-center gap-y-1 border-(--rule-strong) pt-2 font-mono text-[11px] tabular-nums rule-dashed-t">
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
      </div>

      {hasBudget && (
        <BudgetProgressStrip
          budgetCents={monthlyBudgetCents}
          expenseCents={summary.totalExpense}
          plannedExpenseCents={plannedExpense}
          onEdit={onEditBudget}
          className="mt-2.5 border-t border-dashed border-(--rule-hairline)/70 pt-2"
        />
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
          <span className="font-semibold text-(--ink-secondary)">
            ¥{centsToYuan(plannedExpense)}
          </span>
        </div>
      )}

      {showNextMonthPlanned && cashflowOverview && (
        <div className="mt-2 border-t border-dashed border-(--rule-hairline)/70 pt-2 font-mono text-[11px] tabular-nums">
          {onJumpToMonth ? (
            <PaperButton
              type="button"
              variant="ghost"
              size="flush"
              fullWidth
              onClick={() => onJumpToMonth(cashflowOverview.nextMonthKey)}
              className="-mx-1.5 -my-1 w-[calc(100%+0.75rem)] justify-between gap-2 rounded-(--radius-xs) px-1.5 py-1 font-mono text-[11px] font-normal tabular-nums hover:bg-(--paper-hover)/60"
            >
              <span className="text-(--ink-tertiary)">下月待入账</span>
              <span className="inline-flex items-center gap-0.5 font-semibold text-(--ink-secondary)">
                <span>¥{centsToYuan(cashflowOverview.nextMonthPlannedExpense)}</span>
                <CaretRight className="size-3 shrink-0 text-(--ink-faint)" />
              </span>
            </PaperButton>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <span className="text-(--ink-tertiary)">下月待入账</span>
              <span className="font-semibold text-(--ink-secondary)">
                ¥{centsToYuan(cashflowOverview.nextMonthPlannedExpense)}
              </span>
            </div>
          )}
        </div>
      )}
    </PaperSummaryCard>
  );
};

export default BalanceSummaryCard;
