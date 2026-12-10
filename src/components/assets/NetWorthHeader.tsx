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
import { DotSeparated } from '../ui/DotSeparated';

export interface NetWorthHeaderProps {
  netWorthCents: number;
  assetsCents?: number;
  liabilitiesCents?: number;
  loanNetCents?: number;
  summary?: PendingSettlementSummary | null;
  onClickLoanHub?: () => void;
  className?: string;
}

export const NetWorthHeader: React.FC<NetWorthHeaderProps> = ({
  netWorthCents,
  assetsCents,
  liabilitiesCents,
  loanNetCents,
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

  const hasBreakdown =
    assetsCents !== undefined ||
    liabilitiesCents !== undefined ||
    (loanNetCents !== undefined && loanNetCents !== 0);

  const pendingCount = summary
    ? summary.pendingLoans.length +
      summary.pendingReimbursements.length +
      (summary.pendingInstallments?.length || 0)
    : 0;
  const hasPending = pendingCount > 0;
  const pendingInflow = summary ? summary.lendPendingAmount + summary.reimbPendingAmount : 0;
  const pendingOutflow = summary
    ? summary.borrowPendingAmount + (summary.installmentPendingAmount || 0)
    : 0;

  let formattedLoanNet = '';
  if (loanNetCents !== undefined && loanNetCents !== 0) {
    formattedLoanNet =
      loanNetCents > 0
        ? `+¥${centsToYuan(loanNetCents)}`
        : `-¥${centsToYuan(Math.abs(loanNetCents))}`;
  }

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
          'mb-1.5 font-mono text-2xl leading-tight font-bold tracking-tight tabular-nums sm:text-3xl',
          isNegative ? 'text-(--color-expense)' : 'text-(--ink-solid)'
        )}
      >
        {formattedNetWorth}
      </div>

      {hasBreakdown && (
        <DotSeparated className="mb-2 flex flex-wrap items-center gap-1 font-mono text-[10px] text-(--ink-tertiary) tabular-nums">
          {assetsCents !== undefined && <span>资产 ¥{centsToYuan(assetsCents)}</span>}
          {liabilitiesCents !== undefined && liabilitiesCents > 0 && (
            <span>负债 ¥{centsToYuan(liabilitiesCents)}</span>
          )}
          {formattedLoanNet && <span>借贷净额 {formattedLoanNet}</span>}
        </DotSeparated>
      )}

      {summary && (
        <PaperButton
          type="button"
          variant="ghost"
          size="flush"
          fullWidth
          onClick={onClickLoanHub}
          className="-mx-1 mt-1 h-auto w-[calc(100%+0.5rem)] justify-between rounded-(--radius-sm) px-1 pt-2.5 pb-0.5 text-left font-normal rule-dashed-t hover:bg-(--paper-hover)/50"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="paper-icon-box size-6 text-(--color-accent)">
              <ArrowLeftRight className="stroke-1.8 size-3.5" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-(--ink-primary)">待结算</div>
              {hasPending && (
                <div className="truncate font-mono text-[10px] text-(--ink-tertiary) tabular-nums">
                  待收款 ¥{centsToYuan(pendingInflow)} · 待还款 ¥{centsToYuan(pendingOutflow)}
                </div>
              )}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {hasPending ? (
              <span
                className={cn(
                  'rounded-(--btn-radius) bg-(--paper-sunken) px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums',
                  summary.netPendingAmount > 0 && 'text-(--color-income)',
                  summary.netPendingAmount < 0 && 'text-(--color-expense)',
                  summary.netPendingAmount === 0 && 'text-(--color-accent)'
                )}
              >
                净待结 {netPendingFormatted}
              </span>
            ) : (
              <span className="font-mono text-[11px] text-(--ink-tertiary)">无待办</span>
            )}
            <CaretRight className="size-3.5 shrink-0 text-(--ink-faint)" />
          </div>
        </PaperButton>
      )}
    </PaperSummaryCard>
  );
};

export default NetWorthHeader;
