import React, { useState } from 'react';
import type { Category } from '../../types/category';
import type { Account } from '../../types/account';
import type { Transaction } from '../../types/transaction';
import type { PeriodMode } from '../../domain/finance/periodStats';
import { TransactionGroup } from '../ledger/TransactionGroup';
import { centsToYuan } from '../../domain/finance/balanceCalculator';
import { CategoryBadge } from '../ui/CategoryBadge';
import { PaperCard } from '../ui/PaperCard';
import type { CategoryDrilldownData } from './StatsView';

export interface CategoryDetailSubPageProps {
  data: CategoryDrilldownData;
  categories: Category[];
  accounts: Account[];
  onSelectTransaction?: (tx: Transaction) => void;
}

function getDiffColor(type: 'expense' | 'income', diff: number): string {
  if (diff === 0) return 'text-(--ink-tertiary)';
  if (type === 'income') {
    if (diff > 0) return 'text-(--color-income)';
    return 'text-(--color-expense)';
  }
  if (diff > 0) return 'text-(--color-expense)';
  return 'text-(--color-income)';
}

function formatDiffText(diff: number): string {
  if (diff > 0) return `+¥${centsToYuan(diff)}`;
  if (diff < 0) return `-¥${centsToYuan(Math.abs(diff))}`;
  return '持平';
}

function getPeriodDiffLabel(mode?: PeriodMode): string {
  if (mode === 'week') return '较上周';
  if (mode === 'month') return '较上月';
  if (mode === 'year') return '较上年';
  return '较上期';
}

export const CategoryDetailSubPage: React.FC<CategoryDetailSubPageProps> = ({
  data,
  categories,
  accounts,
  onSelectTransaction,
}) => {
  const {
    category,
    periodLabel,
    transactions,
    totalExpense,
    categoryPercentage,
    previousAmount,
    isNew,
    mode,
  } = data;
  const [filteredCount, setFilteredCount] = useState<number | null>(null);
  const txType: 'expense' | 'income' =
    data.txType ?? (category.type === 'income' ? 'income' : 'expense');
  const diff = previousAmount !== undefined ? totalExpense - previousAmount : null;
  const diffLabel = getPeriodDiffLabel(mode);
  const grossSum = transactions.reduce((sum, tx) => sum + tx.amount, 0);
  const hasNetAdjustment = txType === 'expense' && grossSum > totalExpense;
  let totalLabel = '本期支出合计';
  if (txType === 'income') {
    totalLabel = '本期收入合计';
  } else if (hasNetAdjustment) {
    totalLabel = '本期净支出';
  }
  const activeCount = filteredCount ?? transactions.length;

  return (
    <div className="space-y-3.5 p-4 pb-12">
      <PaperCard rounded="md" padding="md" className="w-full space-y-2.5 shadow-xs select-none">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <CategoryBadge category={category} type={txType} size="sm" />
            <span className="truncate font-mono text-xs text-(--ink-secondary)">{periodLabel}</span>
          </div>
          <span className="shrink-0 font-mono text-xs text-(--ink-secondary)">
            占比 <strong className="text-(--ink-solid)">{categoryPercentage}%</strong>
          </span>
        </div>

        <div>
          <div className="mb-0.5 text-[11px] text-(--ink-tertiary)">{totalLabel}</div>
          <div className="font-mono text-2xl font-bold text-(--ink-solid) tabular-nums">
            ¥{centsToYuan(totalExpense)}
          </div>
        </div>

        {(isNew || diff !== null) && (
          <div className="flex flex-wrap items-center gap-2 border-t border-(--rule-hairline)/60 pt-2 text-xs text-(--ink-secondary)">
            {isNew ? (
              <span className="rounded-(--badge-radius) bg-(--paper-sunken) px-1.5 py-0.5 font-mono text-[10px] font-medium text-(--ink-secondary)">
                本期新增
              </span>
            ) : (
              diff !== null && (
                <span className="font-mono text-[11px]">
                  {diffLabel}{' '}
                  <strong className={getDiffColor(txType, diff)}>
                    {formatDiffText(diff)}
                  </strong>
                </span>
              )
            )}
          </div>
        )}
      </PaperCard>

      <div className="space-y-1.5 pt-1">
        <div className="flex items-center justify-between px-1 select-none">
          <span className="text-xs font-semibold text-(--ink-secondary)">分类明细</span>
          <span className="font-mono text-[11px] text-(--ink-tertiary)">
            {activeCount !== transactions.length
              ? `筛选 ${activeCount} / ${transactions.length} 笔`
              : `共 ${transactions.length} 笔`}
          </span>
        </div>

        <TransactionGroup
          transactions={transactions}
          categories={categories}
          accounts={accounts}
          onSelectTransaction={onSelectTransaction}
          onFilteredCountChange={setFilteredCount}
          pageSize={20}
          contained
          showFullDate
        />
      </div>
    </div>
  );
};

export default CategoryDetailSubPage;
