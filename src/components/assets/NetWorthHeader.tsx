import React from 'react';
import {
  ArrowsLeftRightIcon as ArrowLeftRight,
  CaretRightIcon as CaretRight,
} from '@phosphor-icons/react';
import { centsToYuan } from '../../domain/finance/balanceCalculator';
import type { PendingSettlementSummary } from '../../domain/transaction/transactionService';
import { cn } from '../../utils/cn';
import { PaperSummaryCard } from '../ui/PaperSummaryCard';

export interface NetWorthHeaderProps {
  netWorthCents: number;
  summary?: PendingSettlementSummary | null;
  onClickLoanHub?: () => void;
  className?: string;
}

export const NetWorthHeader: React.FC<NetWorthHeaderProps> = ({
  netWorthCents,
  summary,
  onClickLoanHub,
  className,
}) => {
  let statusText = '净资产';
  let statusStampClass = 'stamp-income text-(--color-income)';
  if (netWorthCents < 0) {
    statusText = '净负债';
    statusStampClass = 'stamp-expense text-(--color-expense)';
  } else if (netWorthCents === 0) {
    statusText = '收支平衡';
    statusStampClass = 'stamp-muted text-(--ink-tertiary)';
  }

  return (
    <PaperSummaryCard
      tapeClassName="-top-2"
      className={cn('w-full p-4 sm:p-5', className)}
    >
      <div className="mb-1 flex items-center justify-between">
        <span className="font-mono text-[11px] font-medium text-(--ink-tertiary)">净资产总额</span>
        <span className={cn('real-stamp px-1 py-0.5 text-[9px]', statusStampClass)}>
          {statusText}
        </span>
      </div>

      <div className="mb-2 font-mono text-2xl leading-tight font-bold tracking-tight text-(--ink-solid) tabular-nums sm:text-3xl">
        ¥ {centsToYuan(netWorthCents)}
      </div>

      {summary && (
        <div
          onClick={onClickLoanHub}
          className="-mx-1 mt-1 flex cursor-pointer items-center justify-between rounded-(--radius-sm) px-1 pt-2.5 transition-all rule-dashed-t hover:bg-(--paper-hover)/50"
        >
          <div className="flex items-center gap-2.5">
            <div className="paper-icon-box size-6 text-(--color-accent)">
              <ArrowLeftRight className="stroke-1.8 size-3.5" />
            </div>
            <div>
              <div className="text-xs font-semibold text-(--ink-primary)">借贷与分期</div>
              <div className="font-mono text-[10px] text-(--ink-tertiary)">
                待收款 ¥{centsToYuan(summary.lendPendingAmount + summary.reimbPendingAmount)} · 待还款 ¥{centsToYuan(summary.borrowPendingAmount + (summary.installmentPendingAmount || 0))}
              </div>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <span
              className={cn(
                'rounded-(--btn-radius) bg-(--paper-sunken) px-2 py-0.5 font-mono text-[11px] font-semibold',
                summary.netPendingAmount > 0 && 'text-(--color-income)',
                summary.netPendingAmount < 0 && 'text-(--color-expense)',
                summary.netPendingAmount === 0 && 'text-(--color-accent)'
              )}
            >
              待结算 {summary.netPendingAmount >= 0 ? `+¥${centsToYuan(summary.netPendingAmount)}` : `-¥${centsToYuan(Math.abs(summary.netPendingAmount))}`}
            </span>
            <CaretRight className="size-3.5 shrink-0 text-(--ink-faint)" />
          </div>
        </div>
      )}
    </PaperSummaryCard>
  );
};

export default NetWorthHeader;
