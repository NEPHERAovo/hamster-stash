import React from 'react';
import type { Transaction } from '../../../types/transaction';
import type { Category } from '../../../types/category';
import type { Account } from '../../../types/account';
import { centsToYuan } from '../../../domain/finance/balanceCalculator';
import { CategoryBadge } from '../../ui/CategoryBadge';
import { DotSeparated } from '../../ui/DotSeparated';
import { PluginSlot } from '../../../plugin-sdk/components/PluginSlot';
import { cn } from '../../../utils/cn';
import { formatRowDateTime, getBaseRowClass } from './rowHelpers';
import { LOAN_FLOW_OPTIONS } from '../loanFlowOptions';

export interface LoanTxRowProps {
  transaction: Transaction;
  category?: Category;
  account?: Account;
  isFresh?: boolean;
  isLastInGroup?: boolean;
  showDate?: boolean;
  hideAccountName?: boolean;
  onClick?: () => void;
}

export const LoanTxRow: React.FC<LoanTxRowProps> = ({
  transaction,
  category,
  account,
  isFresh = false,
  isLastInGroup = false,
  showDate = false,
  hideAccountName = false,
  onClick,
}) => {
  const isLend = transaction.loanDirection === 'lend';
  const isRepayment = transaction.loanRole === 'repayment';
  const isInflow = isLend === isRepayment;
  const matchedFlow = LOAN_FLOW_OPTIONS.find(
    (opt) =>
      opt.direction === (isLend ? 'lend' : 'borrow') &&
      opt.role === (isRepayment ? 'repayment' : 'origin')
  );
  const title = transaction.note || matchedFlow?.label || '往来借贷';

  const getLoanBadgeText = () => {
    let action = isLend ? '借出' : '借入';
    if (isRepayment) {
      action = isLend ? '收回' : '还款';
    }
    if (!transaction.loanParty) {
      return action;
    }
    const party = transaction.loanParty.trim();
    const truncatedParty = party.length > 6 ? `${party.slice(0, 6)}…` : party;
    return `${action}·${truncatedParty}`;
  };

  const formattedAmount = centsToYuan(transaction.amount);
  const dateTimeLabel = formatRowDateTime(transaction.date, transaction.createdAt, showDate);

  return (
    <div
      onClick={onClick}
      className={getBaseRowClass(isFresh, isLastInGroup, transaction.isPlanned ? 'opacity-80' : undefined)}
      data-is-last={isLastInGroup ? 'true' : undefined}
    >
      <div className="mr-3 shrink-0">
        <CategoryBadge
          category={category}
          type="loan"
          iconName={category?.icon || 'hand-coins'}
        />
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="truncate text-[13px] leading-tight font-medium text-(--ink-primary)">
            {title}
          </span>
          {transaction.isPlanned && (
            <span className="real-stamp stamp-muted px-1 py-0.5 text-[9px]">
              待入账
            </span>
          )}
          <span className="real-stamp px-1 py-0.5 text-[9px] text-(--color-accent)">
            {getLoanBadgeText()}
          </span>
          <PluginSlot name="tx.row.badges" context={{ transaction, category, account }} />
        </div>

        <DotSeparated className="flex items-center gap-1 font-mono text-[11px] text-(--ink-tertiary)">
          <span>{dateTimeLabel}</span>
          {Boolean(transaction.note) && <span>往来借贷</span>}
          {!hideAccountName && <span>{account?.name || '未知账户'}</span>}
        </DotSeparated>
      </div>

      <div className="ml-2.5 shrink-0 text-right">
        <span
          className={cn(
            'font-mono text-sm font-semibold tracking-tight tabular-nums',
            isInflow ? 'text-(--color-income)' : 'text-(--color-expense)'
          )}
        >
          {isInflow ? `+${formattedAmount}` : `-${formattedAmount}`}
        </span>
      </div>
    </div>
  );
};
