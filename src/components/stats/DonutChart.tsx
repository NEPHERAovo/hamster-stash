import React from 'react';
import { centsToYuan } from '../../domain/finance/balanceCalculator';
import type { CategoryStatItem } from '../../domain/finance/periodStats';
import { cn } from '../../utils/cn';

export interface DonutChartProps {
  items: CategoryStatItem[];
  totalExpense?: number;
  totalAmount?: number;
  circumference: number;
  className?: string;
  periodKey?: string;
  centerLabel?: string;
  onSelectCategory?: (categoryId: string) => void;
  activeCategoryId?: string;
}

function getDonutAmountColor(isBalanceMode: boolean, amount: number): string {
  if (!isBalanceMode) return 'text-(--ink-primary)';
  return amount < 0 ? 'text-(--color-expense)' : 'text-(--color-income)';
}

function getDonutAmountSizeClass(textLength: number): string {
  if (textLength >= 13) return 'text-lg sm:text-xl';
  if (textLength >= 11) return 'text-xl sm:text-2xl';
  return 'text-2xl sm:text-[26px]';
}

export const DonutChart: React.FC<DonutChartProps> = ({
  items,
  totalExpense = 0,
  totalAmount,
  circumference,
  className,
  periodKey,
  centerLabel = '总支出',
  onSelectCategory,
  activeCategoryId,
}) => {
  const displayAmount = totalAmount !== undefined ? totalAmount : totalExpense;
  const isBalanceMode = centerLabel === '净结余';
  const visibleItems = items.filter((item) => item.amount > 0);
  const displayText =
    displayAmount < 0
      ? `-¥${centsToYuan(Math.abs(displayAmount))}`
      : `¥${centsToYuan(displayAmount)}`;
  const interactive = Boolean(onSelectCategory) && !isBalanceMode;

  return (
    <div className={cn('flex w-full items-center justify-between gap-4 px-1', className)}>
      <div className="relative size-[104px] shrink-0 sm:size-[112px]">
        <svg key={periodKey} viewBox="0 0 130 130" className="donut-ring-spin size-full -rotate-90">
          {visibleItems.map((item) => {
            const visibleDash =
              visibleItems.length > 1 ? Math.max(0.8, item.dashLength - 1.8) : item.dashLength;
            const isActive = activeCategoryId === item.categoryId;
            const isDimmed = Boolean(activeCategoryId) && !isActive;

            return (
              <circle
                key={item.categoryId}
                cx={65}
                cy={65}
                r={52}
                fill="none"
                strokeWidth={isActive ? 19 : 17}
                stroke={item.color}
                strokeDasharray={`${visibleDash} ${circumference}`}
                strokeDashoffset={-item.dashOffset}
                opacity={isDimmed ? 0.45 : 1}
                role={interactive ? 'button' : undefined}
                tabIndex={interactive ? 0 : undefined}
                aria-label={interactive ? `查看「${item.name}」明细` : undefined}
                className={interactive ? 'cursor-pointer transition-all duration-150 hover:opacity-85' : undefined}
                onClick={interactive ? () => onSelectCategory?.(item.categoryId) : undefined}
                onKeyDown={
                  interactive
                    ? (e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectCategory?.(item.categoryId);
                        }
                      }
                    : undefined
                }
              />
            );
          })}
        </svg>
      </div>

      <div className="min-w-0 flex-1 space-y-1 text-right select-none">
        <div className="font-mono text-[11px] font-medium text-(--ink-tertiary)">
          {centerLabel}
        </div>
        <div
          className={cn(
            'font-mono leading-tight font-bold tracking-tight tabular-nums',
            getDonutAmountSizeClass(displayText.length),
            getDonutAmountColor(isBalanceMode, displayAmount)
          )}
        >
          {displayText}
        </div>
      </div>
    </div>
  );
};

export default DonutChart;
