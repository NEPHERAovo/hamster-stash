import React, { useMemo, useState } from 'react';
import type { Account } from '../../types/account';
import type { Transaction } from '../../types/transaction';
import { computeNetWorthMonthlyTrends } from '../../domain/finance/periodStats';
import { centsToYuan } from '../../domain/finance/balanceCalculator';
import { currentYearMonth } from '../../utils/date';
import { PaperCard } from '../ui/PaperCard';
import { SegToggle } from '../ui/SegToggle';
import { cn } from '../../utils/cn';

export interface NetWorthTrendCardProps {
  accounts: Account[];
  transactions: Transaction[];
  targetEndMonth?: string;
  className?: string;
}

function formatSignedYuan(cents: number): string {
  if (cents > 0) return `+¥${centsToYuan(cents)}`;
  if (cents < 0) return `-¥${centsToYuan(Math.abs(cents))}`;
  return '¥0.00';
}

function formatAmountYuan(cents: number): string {
  if (cents < 0) return `-¥${centsToYuan(Math.abs(cents))}`;
  return `¥${centsToYuan(cents)}`;
}

export const NetWorthTrendCard: React.FC<NetWorthTrendCardProps> = ({
  accounts,
  transactions,
  targetEndMonth,
  className,
}) => {
  const [rangeMonths, setRangeMonths] = useState<'6' | '12'>('6');
  const [selectedYm, setSelectedYm] = useState<string | null>(null);

  const endMonth = targetEndMonth || currentYearMonth();
  const count = rangeMonths === '12' ? 12 : 6;

  const points = useMemo(
    () => computeNetWorthMonthlyTrends(accounts, transactions, endMonth, count),
    [accounts, transactions, endMonth, count]
  );

  if (accounts.length === 0 || points.length === 0) {
    return null;
  }

  const activeIndex = (() => {
    if (selectedYm) {
      const idx = points.findIndex((p) => p.yearMonth === selectedYm);
      if (idx >= 0) return idx;
    }
    return points.length - 1;
  })();

  const activePoint = points[activeIndex];
  const amounts = points.map((p) => p.amount);
  const minVal = Math.min(...amounts);
  const maxVal = Math.max(...amounts);
  const span = maxVal - minVal;

  const svgWidth = 360;
  const svgHeight = 132;
  const padLeft = 18;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 26;
  const plotW = svgWidth - padLeft - padRight;
  const plotH = svgHeight - padTop - padBottom;
  const stepX = points.length > 1 ? plotW / (points.length - 1) : 0;

  const coords = points.map((p, idx) => {
    const cx = points.length > 1 ? padLeft + idx * stepX : padLeft + plotW / 2;
    const normalized = span > 0 ? (p.amount - minVal) / span : 0.5;
    const cy = padTop + (1 - normalized) * (plotH - 8) + 4;
    return { cx, cy, point: p, idx };
  });

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.cx.toFixed(1)} ${c.cy.toFixed(1)}`)
    .join(' ');
  const baselineY = svgHeight - padBottom;
  const areaPath =
    coords.length > 1
      ? `${linePath} L ${coords[coords.length - 1].cx.toFixed(1)} ${baselineY} L ${coords[0].cx.toFixed(1)} ${baselineY} Z`
      : '';

  const showZeroLine = minVal < 0 && maxVal > 0;
  const zeroY = showZeroLine ? padTop + (1 - (0 - minVal) / span) * (plotH - 8) + 4 : null;

  const diffColorClass = (() => {
    if (activePoint.diffFromPrev === null || activePoint.diffFromPrev === 0) {
      return 'text-(--ink-tertiary)';
    }
    return activePoint.diffFromPrev > 0 ? 'text-(--color-income)' : 'text-(--color-expense)';
  })();

  const [activeYear, activeMonth] = activePoint.yearMonth.split('-');
  const activeMonthLabel = `${activeYear}年${Number(activeMonth)}月`;
  const showEveryOtherLabel = points.length > 6;

  return (
    <PaperCard
      rounded="md"
      padding="none"
      className={cn('w-full p-3.5 shadow-xs select-none sm:p-4', className)}
    >
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold tracking-tight text-(--ink-primary)">
          净资产趋势
        </span>
        <SegToggle
          options={[
            { value: '6', label: '6月' },
            { value: '12', label: '12月' },
          ]}
          value={rangeMonths}
          onChange={(val) => setRangeMonths(val as '6' | '12')}
          size="sm"
          fullWidth={false}
        />
      </div>

      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 font-mono tabular-nums">
        <div className="flex items-baseline gap-2">
          <span className="text-[11px] text-(--ink-tertiary)">{activeMonthLabel}</span>
          <span className="text-base font-bold text-(--ink-solid)">
            {formatAmountYuan(activePoint.amount)}
          </span>
        </div>
        {activePoint.diffFromPrev !== null && (
          <span className={cn('text-[11px] font-medium', diffColorClass)}>
            较上月 {formatSignedYuan(activePoint.diffFromPrev)}
          </span>
        )}
      </div>

      {activePoint.loanNetBalance !== 0 && (
        <div className="mb-1.5 font-mono text-[10px] text-(--ink-tertiary) tabular-nums">
          账户 {formatAmountYuan(activePoint.accountsBalance)} · 借贷净额{' '}
          {formatSignedYuan(activePoint.loanNetBalance)}
        </div>
      )}

      <div className="relative w-full">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="h-auto w-full overflow-visible select-none"
          role="img"
          aria-label="月度净资产趋势图"
        >
          <line
            x1={padLeft - 4}
            y1={baselineY}
            x2={svgWidth - padRight + 4}
            y2={baselineY}
            stroke="var(--rule-hairline)"
            strokeWidth="1"
          />
          <line
            x1={padLeft - 4}
            y1={padTop + plotH * 0.5}
            x2={svgWidth - padRight + 4}
            y2={padTop + plotH * 0.5}
            stroke="var(--rule-hairline)"
            strokeWidth="1"
            strokeDasharray="3 3"
            opacity="0.5"
          />
          {zeroY !== null && (
            <line
              x1={padLeft - 4}
              y1={zeroY}
              x2={svgWidth - padRight + 4}
              y2={zeroY}
              stroke="var(--color-expense)"
              strokeWidth="1"
              strokeDasharray="2 3"
              opacity="0.45"
            />
          )}

          {areaPath && (
            <path d={areaPath} fill="var(--color-accent)" opacity="0.1" />
          )}

          <path
            d={linePath}
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {coords.map((c) => {
            const isSelected = c.idx === activeIndex;
            const hitWidth = points.length > 1 ? stepX : plotW;
            const hitX = c.cx - hitWidth / 2;
            const shouldShowLabel =
              !showEveryOtherLabel || c.idx % 2 === 1 || c.idx === points.length - 1 || isSelected;

            return (
              <g key={c.point.yearMonth}>
                {isSelected && (
                  <>
                    <line
                      x1={c.cx}
                      y1={padTop}
                      x2={c.cx}
                      y2={baselineY}
                      stroke="var(--ink-faint)"
                      strokeWidth="1"
                      strokeDasharray="2 2"
                      opacity="0.6"
                    />
                    <circle
                      cx={c.cx}
                      cy={c.cy}
                      r={7}
                      fill="none"
                      stroke="var(--color-accent)"
                      strokeWidth="1.2"
                      opacity="0.4"
                    />
                  </>
                )}
                <circle
                  cx={c.cx}
                  cy={c.cy}
                  r={isSelected ? 4 : 2.6}
                  fill="var(--paper-sheet)"
                  stroke={isSelected ? 'var(--color-accent)' : 'var(--ink-secondary)'}
                  strokeWidth={isSelected ? 2.2 : 1.5}
                />
                {shouldShowLabel && (
                  <text
                    x={c.cx}
                    y={svgHeight - 8}
                    textAnchor="middle"
                    className={cn(
                      'font-mono text-[10px] transition-colors',
                      isSelected ? 'fill-(--ink-solid) font-bold' : 'fill-(--ink-tertiary) font-normal'
                    )}
                  >
                    {c.point.label}
                  </text>
                )}
                <rect
                  x={hitX}
                  y={0}
                  width={hitWidth}
                  height={svgHeight}
                  fill="transparent"
                  className="cursor-pointer"
                  data-testid={`networth-point-${c.point.yearMonth}`}
                  onClick={() => setSelectedYm(c.point.yearMonth)}
                />
              </g>
            );
          })}
        </svg>
      </div>
    </PaperCard>
  );
};

export default NetWorthTrendCard;
