import React, { useState } from 'react';
import { CaretRightIcon as ChevronRight, CaretDownIcon, CaretUpIcon } from '@phosphor-icons/react';
import { PaperButton } from '../ui/PaperButton';
import { CategoryBadge } from '../ui/CategoryBadge';
import { centsToYuan } from '../../domain/finance/balanceCalculator';
import type { CategoryStatItem } from '../../domain/finance/periodStats';
import { cn } from '../../utils/cn';

export interface SpendingRankListProps {
  items: CategoryStatItem[];
  totalExpense?: number;
  onSelectCategory?: (categoryId: string) => void;
  className?: string;
  txType?: 'expense' | 'income';
  diffLabel?: string;
}

function getDiffColor(txType: 'expense' | 'income', diff: number): string {
  if (diff === 0) {
    return 'text-(--ink-tertiary)';
  }
  if (txType === 'income') {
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

export const SpendingRankList: React.FC<SpendingRankListProps> = ({
  items,
  onSelectCategory,
  className,
  txType = 'expense',
  diffLabel = '较上期',
}) => {
  const [isExpanded, setIsExpanded] = useState(false);

  if (items.length === 0) {
    return null;
  }

  const hasMore = items.length > 5;
  const displayedItems = isExpanded || !hasMore ? items : items.slice(0, 5);

  return (
    <div className={cn('pt-0.5', className)}>
      <div className="flex items-center justify-between px-1 pb-1 font-mono text-[10px] text-(--ink-faint)">
        <span>分类 · 占比</span>
        <span className="pr-5.5">本期 / {diffLabel}</span>
      </div>
      <div className="divide-y divide-dashed divide-(--rule-hairline)/60">
        {displayedItems.map((item) => {
          const previousAmount = item.previousAmount ?? 0;
          const diff = item.amount - previousAmount;
          const diffText = formatDiffText(diff);
          const diffColor = getDiffColor(txType, diff);
          const barWidth = Math.max(4, Math.min(100, item.percentage));

          return (
            <div key={item.categoryId}>
              <PaperButton
                variant="ghost"
                fullWidth
                size="sm"
                onClick={() => onSelectCategory?.(item.categoryId)}
                className="group flex h-auto cursor-pointer items-center justify-between rounded-(--radius-sm) border-0 !px-1 py-2 text-left font-normal transition-colors hover:bg-(--paper-sunken)/60"
                title={`查看「${item.name}」明细`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <CategoryBadge
                    iconName={item.icon}
                    type={txType}
                    size="md"
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex items-baseline gap-1.5">
                      <span className="truncate text-[13px] font-medium text-(--ink-primary)">
                        {item.name}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-(--ink-tertiary) tabular-nums">
                        {item.percentage}%
                      </span>
                    </div>
                    <div className="h-[3px] w-full max-w-30 overflow-hidden rounded-full bg-(--paper-sunken)">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{ width: `${barWidth}%`, backgroundColor: item.color }}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <div className="flex flex-col items-end gap-0.5 font-mono tabular-nums">
                    <span className="text-[13px] font-semibold text-(--ink-primary) tabular-nums">
                      ¥{centsToYuan(item.amount)}
                    </span>
                    {item.isNew ? (
                      <span className="rounded-(--badge-radius) bg-(--paper-sunken) px-1.5 py-px text-[10px] font-medium text-(--ink-secondary)">
                        新增
                      </span>
                    ) : (
                      <span
                        className={cn(
                          'text-[11px] font-medium tabular-nums',
                          diffColor
                        )}
                      >
                        {diffText}
                      </span>
                    )}
                  </div>
                  <ChevronRight className="size-3.5 shrink-0 text-(--ink-faint) transition-colors group-hover:text-(--ink-secondary)" />
                </div>
              </PaperButton>
            </div>
          );
        })}
      </div>

      {hasMore && (
        <div className="pt-2 text-center">
          <PaperButton
            variant="ghost"
            size="sm"
            onClick={() => setIsExpanded((prev) => !prev)}
            className="h-auto gap-1 border-0 py-1 text-xs text-(--ink-tertiary) hover:text-(--ink-primary)"
          >
            <span>{isExpanded ? '收起' : `展开其余 ${items.length - 5} 项`}</span>
            {isExpanded ? (
              <CaretUpIcon className="size-3.5" />
            ) : (
              <CaretDownIcon className="size-3.5" />
            )}
          </PaperButton>
        </div>
      )}
    </div>
  );
};

export default SpendingRankList;
