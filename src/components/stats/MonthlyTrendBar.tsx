import React, { useState, useRef } from 'react';
import { CaretLeftIcon as ChevronLeft, CaretRightIcon as ChevronRight } from '@phosphor-icons/react';
import type { TrendItem } from '../../domain/finance/periodStats';
import { PaperButton } from '../ui/PaperButton';
import { PaperIconButton } from '../ui/PaperIconButton';
import { PaperCard } from '../ui/PaperCard';
import { SegToggle } from '../ui/SegToggle';
import { centsToYuan } from '../../domain/finance/balanceCalculator';
import { triggerHaptic } from '../../utils/haptics';
import { cn } from '../../utils/cn';

export type { TrendItem };

export interface MonthlyTrendBarProps<T extends TrendItem = TrendItem> {
  title: string;
  trends: T[];
  className?: string;
  onStepPrev?: () => void;
  onStepNext?: () => void;
  onSwipePrev?: () => void;
  onSwipeNext?: () => void;
  onResetLatest?: () => void;
  canStepNext?: boolean;
  stepUnitLabel?: string;
  barColor?: string;
  dimension?: 'expense' | 'income' | 'balance';
  onDimensionChange?: (dim: 'expense' | 'income' | 'balance') => void;
  headerRight?: React.ReactNode;
  diffLabel?: string;
  invertDiffColor?: boolean;
  renderExtra?: (activeItem: T, activeIndex: number) => React.ReactNode;
}

function formatAmountYuan(cents: number): string {
  if (cents < 0) return `-¥${centsToYuan(Math.abs(cents))}`;
  return `¥${centsToYuan(cents)}`;
}

function formatCompactChartLabel(cents: number): string {
  const abs = Math.abs(cents);
  if (abs >= 1000000) {
    const wan = (abs / 1000000).toFixed(1).replace(/\.0$/, '');
    return cents < 0 ? `-¥${wan}万` : `¥${wan}万`;
  }
  return formatAmountYuan(cents);
}

function resolveSignedBarColor(amount: number): string {
  if (amount > 0) return 'var(--color-income)';
  if (amount < 0) return 'var(--color-expense)';
  return 'var(--ink-faint)';
}

function formatSignedYuan(cents: number): string {
  if (cents > 0) return `+¥${centsToYuan(cents)}`;
  if (cents < 0) return `-¥${centsToYuan(Math.abs(cents))}`;
  return '¥0.00';
}

function getDiffColorClass(diff: number, invertDiffColor: boolean): string {
  if (diff === 0) return 'text-(--ink-tertiary)';
  const isPositive = diff > 0;
  if (invertDiffColor) {
    return isPositive ? 'text-(--color-expense)' : 'text-(--color-income)';
  }
  return isPositive ? 'text-(--color-income)' : 'text-(--color-expense)';
}

export function MonthlyTrendBar<T extends TrendItem = TrendItem>({
  title,
  trends,
  className,
  onStepPrev,
  onStepNext,
  onSwipePrev,
  onSwipeNext,
  onResetLatest,
  canStepNext = false,
  stepUnitLabel = '月',
  barColor = 'var(--color-expense)',
  dimension,
  onDimensionChange,
  headerRight,
  diffLabel = '较上月',
  invertDiffColor = false,
  renderExtra,
}: MonthlyTrendBarProps<T>): React.ReactElement | null {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const touchIdRef = useRef<number | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const isVerticalScrollRef = useRef(false);

  if (trends.length === 0) {
    return null;
  }

  const getItemKey = (item: T, idx: number): string => item.key ?? `${item.label}-${idx}`;

  const activeIdx = (() => {
    if (selectedKey !== null) {
      const idx = trends.findIndex((item, i) => getItemKey(item, i) === selectedKey);
      if (idx >= 0) return idx;
    }
    return trends.length - 1;
  })();

  const activeItem = trends[activeIdx];
  const activePeriodText = activeItem.periodLabel || activeItem.label;
  const hasDiff = activeItem.diffFromPrev !== undefined && activeItem.diffFromPrev !== null;

  const maxAmount = Math.max(...trends.map((t) => t.amount), 0);
  const minAmount = Math.min(...trends.map((t) => t.amount), 0);
  const hasNegative = minAmount < 0;
  const isAllZero = trends.every((t) => t.amount === 0);
  const useSignedColors = hasNegative || dimension === 'balance';

  const svgWidth = 360;
  const svgHeight = 148;
  const paddingLeft = 24;
  const paddingRight = 24;
  const paddingTop = 26;
  const paddingBottom = hasNegative ? 32 : 26;

  const plotW = svgWidth - paddingLeft - paddingRight;
  const plotH = svgHeight - paddingTop - paddingBottom;

  const totalRange = hasNegative ? (maxAmount - minAmount) || 1 : maxAmount || 1;
  const baseY = hasNegative
    ? paddingTop + (maxAmount / totalRange) * (plotH - 6)
    : svgHeight - paddingBottom;

  const colW = plotW / trends.length;
  const barW = Math.min(20, Math.max(8, Math.round(colW * 0.38)));
  const isDense = trends.length > 6;

  const pointsData = trends.map((t, idx) => {
    const cx = paddingLeft + (idx + 0.5) * colW;
    let barH = 2;
    let barY = baseY;
    const pointColor = useSignedColors ? resolveSignedBarColor(t.amount) : barColor;

    if (hasNegative) {
      if (t.amount > 0) {
        barH = Math.max(3, Math.round((t.amount / totalRange) * (plotH - 6)));
        barY = baseY - barH;
      } else if (t.amount < 0) {
        barH = Math.max(3, Math.round((Math.abs(t.amount) / totalRange) * (plotH - 6)));
        barY = baseY;
      }
    } else {
      const ratio = maxAmount > 0 ? t.amount / maxAmount : 0;
      barH = t.amount > 0 ? Math.max(4, Math.round(ratio * (plotH - 10))) : 2;
      barY = baseY - barH;
    }

    let cy = baseY;
    if (t.amount > 0) {
      cy = barY;
    } else if (t.amount < 0) {
      cy = barY + barH;
    }
    return { cx, cy, barX: cx - barW / 2, barY, barH, item: t, idx, pointColor };
  });

  const polylinePoints = pointsData.map((p) => `${p.cx},${p.cy}`).join(' ');

  const resetTouchState = () => {
    touchIdRef.current = null;
    touchStartXRef.current = null;
    touchStartYRef.current = null;
    isVerticalScrollRef.current = false;
  };

  const triggerStepPrev = () => {
    resetTouchState();
    setSelectedKey(null);
    onStepPrev?.();
  };

  const triggerStepNext = () => {
    resetTouchState();
    setSelectedKey(null);
    onStepNext?.();
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) {
      resetTouchState();
      return;
    }
    const touch = e.touches[0];
    touchIdRef.current = typeof touch.identifier === 'number' ? touch.identifier : null;
    touchStartXRef.current = touch.clientX;
    touchStartYRef.current = touch.clientY;
    isVerticalScrollRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchStartXRef.current === null || touchStartYRef.current === null) return;
    if (e.touches.length !== 1) {
      resetTouchState();
      return;
    }
    const touch = e.touches[0];
    if (touchIdRef.current !== null && touch.identifier !== touchIdRef.current) return;
    const deltaX = touch.clientX - touchStartXRef.current;
    const deltaY = touch.clientY - touchStartYRef.current;
    if (Math.abs(deltaY) > Math.abs(deltaX) && Math.abs(deltaY) > 10) {
      isVerticalScrollRef.current = true;
    }
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (
      touchStartXRef.current === null ||
      touchStartYRef.current === null ||
      isVerticalScrollRef.current
    ) {
      resetTouchState();
      return;
    }
    const trackedId = touchIdRef.current;
    const touch =
      trackedId !== null
        ? Array.from(e.changedTouches).find((t) => t.identifier === trackedId)
        : e.changedTouches[0];
    if (!touch) return;

    const deltaX = touch.clientX - touchStartXRef.current;
    const deltaY = touch.clientY - touchStartYRef.current;
    resetTouchState();

    if (Math.abs(deltaX) > Math.abs(deltaY) * 1.5 && Math.abs(deltaX) > 40) {
      if (deltaX > 0) {
        setSelectedKey(null);
        (onSwipePrev ?? onStepPrev)?.();
      } else if (deltaX < 0 && canStepNext) {
        setSelectedKey(null);
        (onSwipeNext ?? onStepNext)?.();
      }
    }
  };

  const rightControl = headerRight ?? (
    onDimensionChange && dimension ? (
      <SegToggle
        options={[
          { value: 'expense', label: '支出' },
          { value: 'income', label: '收入' },
          { value: 'balance', label: '结余' },
        ]}
        value={dimension}
        onChange={(d) => onDimensionChange(d as 'expense' | 'income' | 'balance')}
        size="sm"
        fullWidth={false}
      />
    ) : null
  );

  const prevBtnLabel = `上个${stepUnitLabel}`;
  const nextBtnLabel = `下个${stepUnitLabel}`;

  return (
    <PaperCard
      rounded="md"
      padding="none"
      data-no-tab-swipe="true"
      className={cn(
        'w-full p-4 shadow-xs transition-all duration-200 select-none sm:p-5',
        className
      )}
    >
      <div className="mb-2 flex items-center justify-between gap-2 select-none">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-[13px] font-semibold tracking-tight text-(--ink-primary)">
            {title}
          </span>
          {(onStepPrev || onStepNext) && (
            <div className="flex shrink-0 items-center gap-1.5">
              <PaperIconButton
                size="sm"
                icon={ChevronLeft}
                onClick={triggerStepPrev}
                title={prevBtnLabel}
                aria-label={prevBtnLabel}
                className="trend-step-btn"
              />
              <PaperIconButton
                size="sm"
                icon={ChevronRight}
                onClick={triggerStepNext}
                disabled={!canStepNext}
                title={nextBtnLabel}
                aria-label={nextBtnLabel}
                className="trend-step-btn"
              />
            </div>
          )}
        </div>

        {rightControl && <div className="shrink-0">{rightControl}</div>}
      </div>

      <div
        data-testid="trend-readout"
        className="mb-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 font-mono tabular-nums"
      >
        <div className="flex items-baseline gap-2">
          <span className="text-[11px] text-(--ink-tertiary)">{activePeriodText}</span>
          <span
            className={cn(
              'text-base font-bold',
              activeItem.amount < 0 ? 'text-(--color-expense)' : 'text-(--ink-solid)'
            )}
          >
            {formatAmountYuan(activeItem.amount)}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {hasDiff && activeItem.diffFromPrev !== null && activeItem.diffFromPrev !== undefined && (
            <span className={cn('text-[11px] font-medium', getDiffColorClass(activeItem.diffFromPrev, invertDiffColor))}>
              {diffLabel} {formatSignedYuan(activeItem.diffFromPrev)}
            </span>
          )}
          {canStepNext && onResetLatest && (
            <PaperButton
              type="button"
              variant="secondary"
              size="xs"
              onClick={() => {
                resetTouchState();
                setSelectedKey(null);
                onResetLatest();
              }}
            >
              最新
            </PaperButton>
          )}
        </div>
      </div>

      {renderExtra?.(activeItem, activeIdx)}

      <div
        className="relative w-full touch-pan-y"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={resetTouchState}
      >
        {isAllZero && (
          <div className="pointer-events-none absolute inset-x-0 top-1/3 z-10 text-center font-mono text-[11px] text-(--ink-faint)">
            本时段暂无变动
          </div>
        )}
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="h-auto w-full overflow-visible select-none"
        >
          <line
            x1={paddingLeft - 6}
            y1={baseY}
            x2={svgWidth - paddingRight + 6}
            y2={baseY}
            stroke="var(--rule-hairline)"
            strokeWidth="1"
            strokeDasharray={hasNegative ? '3 3' : undefined}
          />
          {!hasNegative && (
            <line
              x1={paddingLeft - 6}
              y1={baseY - (plotH - 10) * 0.5}
              x2={svgWidth - paddingRight + 6}
              y2={baseY - (plotH - 10) * 0.5}
              stroke="var(--rule-hairline)"
              strokeWidth="1"
              strokeDasharray="3 3"
              opacity="0.5"
            />
          )}

          {pointsData.map((p) => {
            const isSelected = p.idx === activeIdx;
            return (
              <g key={`bar-${getItemKey(p.item, p.idx)}`}>
                {isSelected && (
                  <line
                    x1={p.cx}
                    y1={paddingTop}
                    x2={p.cx}
                    y2={svgHeight - paddingBottom}
                    stroke="var(--ink-tertiary)"
                    strokeWidth="1"
                    strokeDasharray="2 2"
                    opacity="0.45"
                  />
                )}
                <rect
                  x={p.barX}
                  y={paddingTop}
                  width={barW}
                  height={plotH}
                  rx="4"
                  fill="var(--paper-sunken)"
                  opacity="0.5"
                />
                <rect
                  x={p.barX}
                  y={p.barY}
                  width={barW}
                  height={p.barH}
                  rx="4"
                  fill={useSignedColors ? p.pointColor : barColor}
                  opacity={isSelected ? 1 : 0.45}
                  className="transition-all duration-200"
                />
              </g>
            );
          })}

          <polyline
            points={polylinePoints}
            fill="none"
            stroke="var(--ink-secondary)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity="0.8"
          />

          {pointsData.map((p) => {
            const isSelected = p.idx === activeIdx;
            const showValueLabel = !isAllZero && (!isDense || isSelected);
            const isAdjacentToSelected = isDense && !isSelected && Math.abs(p.idx - activeIdx) === 1;
            const showAxisLabel =
              !isDense ||
              isSelected ||
              ((p.idx % 2 === 1 || p.idx === trends.length - 1) && !isAdjacentToSelected);
            const valueLabelY =
              p.item.amount < 0
                ? Math.min(svgHeight - 23, p.cy + 14)
                : Math.max(12, p.cy - (isSelected ? 14 : 9));

            return (
              <g key={`point-${getItemKey(p.item, p.idx)}`}>
                {isSelected && (
                  <circle
                    cx={p.cx}
                    cy={p.cy}
                    r={7}
                    fill="none"
                    stroke="var(--ink-solid)"
                    strokeWidth="1"
                    opacity="0.4"
                  />
                )}
                <circle
                  cx={p.cx}
                  cy={p.cy}
                  r={isSelected ? 4 : 2.8}
                  fill="var(--paper-sheet)"
                  stroke={isSelected ? 'var(--ink-solid)' : 'var(--ink-secondary)'}
                  strokeWidth={isSelected ? 2.2 : 1.6}
                  className="transition-all duration-150"
                />
                {showValueLabel && (
                  <text
                    x={p.cx}
                    y={valueLabelY}
                    textAnchor="middle"
                    className={cn(
                      'font-mono text-[9px] tabular-nums transition-colors',
                      isSelected ? 'fill-(--ink-solid) font-bold' : 'fill-(--ink-tertiary) font-normal'
                    )}
                  >
                    {formatCompactChartLabel(p.item.amount)}
                  </text>
                )}
                {showAxisLabel && (
                  <>
                    {isSelected && (
                      <rect
                        x={p.cx - Math.min(colW - 4, 40) / 2}
                        y={svgHeight - 19}
                        width={Math.min(colW - 4, 40)}
                        height={15}
                        rx="6"
                        fill="var(--paper-sunken)"
                      />
                    )}
                    <text
                      x={p.cx}
                      y={svgHeight - 8}
                      textAnchor="middle"
                      className={cn(
                        'font-mono transition-colors',
                        isDense ? 'text-[10px]' : 'text-[11px]',
                        isSelected ? 'fill-(--ink-solid) font-bold' : 'fill-(--ink-tertiary) font-normal'
                      )}
                    >
                      {p.item.label}
                    </text>
                  </>
                )}
                <rect
                  x={paddingLeft + p.idx * colW}
                  y={0}
                  width={colW}
                  height={svgHeight}
                  fill="transparent"
                  className="cursor-pointer"
                  data-testid={p.item.testId}
                  onClick={() => {
                    const nextKey = getItemKey(p.item, p.idx);
                    if (p.idx !== activeIdx) {
                      triggerHaptic('tap');
                    }
                    setSelectedKey(nextKey);
                  }}
                />
              </g>
            );
          })}
        </svg>
      </div>
    </PaperCard>
  );
}

export default MonthlyTrendBar;
