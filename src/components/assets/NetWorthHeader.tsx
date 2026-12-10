import React from 'react';
import {
  ArrowsLeftRightIcon as ArrowLeftRight,
  CaretRightIcon as CaretRight,
} from '@phosphor-icons/react';
import { centsToYuan } from '../../domain/finance/balanceCalculator';
import type { PendingSettlementSummary } from '../../domain/transaction/transactionService';
import { cn } from '../../utils/cn';
import { PaperSummaryCard } from '../ui/PaperSummaryCard';
import { PaperButton } from '../ui/PaperButton';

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
    statusText = '净值为零';
    statusStampClass = 'stamp-muted text-(--ink-tertiary)';
  }

  const isNegative = netWorthCents < 0;
  const formattedNetWorth = isNegative
    ? `-¥ ${centsToYuan(Math.abs(netWorthCents))}`
    : `¥ ${centsToYuan(netWorthCents)}`;

  const pendingCount = summary
    ? summary.pendingLoans.length +
      summary.pendingReimbursements.length +
      (summary.pendingInstallments?.length || 0)
    : 0;
  const hasPending = Boolean(summary) && pendingCount > 0;
  const pendingInflow = summary ? summary.lendPendingAmount + summary.reimbPendingAmount : 0;
  const pendingOutflow = summary
    ? summary.borrowPendingAmount + (summary.installmentPendingAmount || 0)
    : 0;

  let netPendingFormatted = '¥0.00';
  if (summary && summary.netPendingAmount > 0) {
    netPendingFormatted = `+¥${centsToYuan(summary.netPendingAmount)}`;
  } else if (summary && summary.netPendingAmount < 0) {
    netPendingFormatted = `-¥${centsToYuan(Math.abs(summary.netPendingAmount))}`;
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

      <div
        className={cn(
          'font-mono text-2xl leading-tight font-bold tracking-tight tabular-nums sm:text-3xl',
          hasPending && 'mb-2.5',
          isNegative ? 'text-(--color-expense)' : 'text-(--ink-solid)'
        )}
      >
        {formattedNetWorth}
      </div>

      {hasPending && summary && (
        <div className="pt-2 rule-dashed-t">
          <PaperButton
            type="button"
            variant="ghost"
            size="flush"
            fullWidth
            onClick={onClickLoanHub}
            className="-mx-1.5 -my-1 w-[calc(100%+0.75rem)] justify-between gap-2 rounded-(--radius-sm) px-1.5 py-1 text-left font-normal hover:bg-(--paper-hover)/50"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="paper-icon-box size-6 shrink-0 text-(--color-accent)">
                <ArrowLeftRight className="stroke-1.8 size-3.5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-(--ink-primary)">待结算</div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 font-mono text-[10px] text-(--ink-tertiary) tabular-nums">
                  {pendingInflow > 0 && <span>待收 ¥{centsToYuan(pendingInflow)}</span>}
                  {pendingOutflow > 0 && <span>待还 ¥{centsToYuan(pendingOutflow)}</span>}
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <span
                className={cn(
                  'font-mono text-xs font-semibold tabular-nums',
                  summary.netPendingAmount > 0 && 'text-(--color-income)',
                  summary.netPendingAmount < 0 && 'text-(--color-expense)',
                  summary.netPendingAmount === 0 && 'text-(--ink-secondary)'
                )}
              >
                {netPendingFormatted}
              </span>
              <CaretRight className="size-3.5 shrink-0 text-(--ink-faint)" />
            </div>
          </PaperButton>
        </div>
      )}
    </PaperSummaryCard>
  );
};

export default NetWorthHeader;
