import React, { useEffect, useMemo, useState } from 'react';
import type { Account } from '../../types/account';
import type { Transaction } from '../../types/transaction';
import { computeNetWorthMonthlyTrends } from '../../domain/finance/periodStats';
import { centsToYuan } from '../../domain/finance/balanceCalculator';
import { currentYearMonth, stepYearMonth } from '../../utils/date';
import { MonthlyTrendBar, type TrendItem } from '../stats/MonthlyTrendBar';
import { DotSeparated } from '../ui/DotSeparated';
import { SegToggle } from '../ui/SegToggle';

export interface NetWorthTrendCardProps {
  accounts: Account[];
  transactions: Transaction[];
  targetEndMonth?: string;
  className?: string;
}

interface NetWorthChartItem extends TrendItem {
  accountsBalance: number;
  loanNetBalance: number;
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
  const [monthOffset, setMonthOffset] = useState<number>(0);

  const baseEndMonth = targetEndMonth || currentYearMonth();
  const count = rangeMonths === '12' ? 12 : 6;

  useEffect(() => {
    setMonthOffset(0);
  }, [baseEndMonth]);

  const effectiveEndMonth = useMemo(
    () => stepYearMonth(baseEndMonth, monthOffset),
    [baseEndMonth, monthOffset]
  );

  const points = useMemo(
    () => computeNetWorthMonthlyTrends(accounts, transactions, effectiveEndMonth, count),
    [accounts, transactions, effectiveEndMonth, count]
  );

  const chartItems: NetWorthChartItem[] = useMemo(() => {
    if (points.length === 0) return [];
    const maxAbs = Math.max(...points.map((p) => Math.abs(p.amount)), 1);
    return points.map((p) => {
      const [y, m] = p.yearMonth.split('-');
      return {
        key: p.yearMonth,
        label: p.label,
        periodLabel: `${y}年${Number(m)}月`,
        amount: p.amount,
        percentage: Math.round((p.amount / maxAbs) * 100),
        diffFromPrev: p.diffFromPrev,
        accountsBalance: p.accountsBalance,
        loanNetBalance: p.loanNetBalance,
        testId: `networth-point-${p.yearMonth}`,
      };
    });
  }, [points]);

  const hasAnyLoanInWindow = useMemo(
    () => chartItems.some((item) => item.loanNetBalance !== 0),
    [chartItems]
  );

  if (accounts.length === 0 || chartItems.length === 0) {
    return null;
  }

  return (
    <MonthlyTrendBar
      title="净资产趋势"
      trends={chartItems}
      className={className}
      barColor="var(--color-accent)"
      onStepPrev={() => setMonthOffset((prev) => prev - 1)}
      onStepNext={() => setMonthOffset((prev) => Math.min(0, prev + 1))}
      onSwipePrev={() => setMonthOffset((prev) => prev - count)}
      onSwipeNext={() => setMonthOffset((prev) => Math.min(0, prev + count))}
      onResetLatest={monthOffset < 0 ? () => setMonthOffset(0) : undefined}
      canStepNext={monthOffset < 0}
      stepUnitLabel="月"
      diffLabel="较上月"
      headerRight={
        <SegToggle
          options={[
            { value: '6', label: '近6月' },
            { value: '12', label: '近12月' },
          ]}
          value={rangeMonths}
          onChange={(val) => setRangeMonths(val as '6' | '12')}
          size="sm"
          fullWidth={false}
        />
      }
      renderExtra={(item) => {
        if (!hasAnyLoanInWindow) return null;
        return (
          <DotSeparated className="mb-1.5 flex min-h-3.5 flex-wrap items-center gap-1 font-mono text-[10px] text-(--ink-tertiary) tabular-nums">
            <span>账户 {formatAmountYuan(item.accountsBalance)}</span>
            {item.loanNetBalance !== 0 && (
              <span>借贷净额 {formatSignedYuan(item.loanNetBalance)}</span>
            )}
          </DotSeparated>
        );
      }}
    />
  );
};

export default NetWorthTrendCard;
