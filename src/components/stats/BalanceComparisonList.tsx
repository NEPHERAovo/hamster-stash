import React from 'react';
import { centsToYuan } from '../../domain/finance/balanceCalculator';
import type { PeriodBalanceSummary } from '../../domain/finance/periodStats';
import { cn } from '../../utils/cn';

export interface BalanceComparisonListProps {
  summary: PeriodBalanceSummary;
}

function formatDiff(diff: number): string {
  if (diff > 0) return `+¥${centsToYuan(diff)}`;
  if (diff < 0) return `-¥${centsToYuan(Math.abs(diff))}`;
  return '持平';
}

function getDiffColor(type: 'income' | 'expense' | 'balance', diff: number): string {
  if (diff === 0) return 'text-(--ink-tertiary)';
  if (type === 'expense') {
    return diff > 0 ? 'text-(--color-expense)' : 'text-(--color-income)';
  }
  return diff > 0 ? 'text-(--color-income)' : 'text-(--color-expense)';
}

export const BalanceComparisonList: React.FC<BalanceComparisonListProps> = ({ summary }) => {
  const incomeDiff = summary.income - summary.previousIncome;
  const expenseDiff = summary.expense - summary.previousExpense;
  const balanceDiff = summary.netBalance - summary.previousNetBalance;

  return (
    <div className="divide-y divide-dashed divide-(--rule-hairline)/60 pt-0.5 text-xs">
      <div className="flex items-center justify-between px-1 py-2">
        <div className="flex items-center gap-2">
          <span className="size-2.5 rounded-(--badge-radius) bg-(--color-income)" />
          <span className="font-medium text-(--ink-primary)">总收入</span>
        </div>
        <div className="flex items-center gap-2 font-mono tabular-nums">
          <span
            className={cn(
              'min-w-18 text-right text-[11px] font-medium tabular-nums',
              getDiffColor('income', incomeDiff)
            )}
          >
            {formatDiff(incomeDiff)}
          </span>
          <span className="min-w-20 text-right text-[13px] font-semibold text-(--ink-primary) tabular-nums">
            ¥{centsToYuan(summary.income)}
          </span>
        </div>
      </div>

      <div className="flex items-center justify-between px-1 py-2">
        <div className="flex items-center gap-2">
          <span className="size-2.5 rounded-(--badge-radius) bg-(--color-expense)" />
          <span className="font-medium text-(--ink-primary)">净支出</span>
        </div>
        <div className="flex items-center gap-2 font-mono tabular-nums">
          <span
            className={cn(
              'min-w-18 text-right text-[11px] font-medium tabular-nums',
              getDiffColor('expense', expenseDiff)
            )}
          >
            {formatDiff(expenseDiff)}
          </span>
          <span className="min-w-20 text-right text-[13px] font-semibold text-(--ink-primary) tabular-nums">
            ¥{centsToYuan(summary.expense)}
          </span>
        </div>
      </div>

      <div className="flex items-center justify-between px-1 py-2">
        <div className="flex items-center gap-2">
          <span className="size-2.5 rounded-(--badge-radius) bg-(--ink-solid)" />
          <span className="font-medium text-(--ink-primary)">净结余</span>
        </div>
        <div className="flex items-center gap-2 font-mono tabular-nums">
          <span
            className={cn(
              'min-w-18 text-right text-[11px] font-medium tabular-nums',
              getDiffColor('balance', balanceDiff)
            )}
          >
            {formatDiff(balanceDiff)}
          </span>
          <span
            className={cn(
              'min-w-20 text-right text-[13px] font-semibold tabular-nums',
              summary.netBalance >= 0 ? 'text-(--color-income)' : 'text-(--color-expense)'
            )}
          >
            {summary.netBalance < 0
              ? `-¥${centsToYuan(Math.abs(summary.netBalance))}`
              : `¥${centsToYuan(summary.netBalance)}`}
          </span>
        </div>
      </div>

      <div className="flex items-center justify-between px-1 py-2">
        <div className="flex items-center gap-2">
          <span className="size-2.5" />
          <span className="font-medium text-(--ink-secondary)">结余储蓄率</span>
        </div>
        <div className="flex items-center gap-2 font-mono tabular-nums">
          <span className="min-w-20 text-right text-[13px] font-semibold text-(--ink-primary) tabular-nums">
            {summary.savingsRate}%
          </span>
        </div>
      </div>
    </div>
  );
};
