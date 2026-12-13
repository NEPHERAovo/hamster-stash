import React from 'react';
import type { Transaction } from '../../../types/transaction';
import type { Category } from '../../../types/category';
import type { Account } from '../../../types/account';
import { centsToYuan } from '../../../domain/finance/balanceCalculator';
import { cn } from '../../../utils/cn';
import { LOAN_FLOW_OPTIONS } from '../loanFlowOptions';
import { TxRowShell } from './TxRowShell';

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

  let action = isLend ? '借出' : '借入';
  if (isRepayment) {
    action = isLend ? '收回' : '还款';
  }
  const party = transaction.loanParty?.trim() || '';
  const loanBadgeText = party
    ? `${action}·${party.length > 6 ? `${party.slice(0, 6)}…` : party}`
    : action;
  const formattedAmount = centsToYuan(transaction.amount);

  return (
    <TxRowShell
      transaction={transaction}
      category={category}
      account={account}
      badgeType="loan"
      badgeIconName={category?.icon || 'hand-coins'}
      title={title}
      isFresh={isFresh}
      isLastInGroup={isLastInGroup}
      showDate={showDate}
      onClick={onClick}
      badges={
        <span className="real-stamp px-1 py-0.5 text-[9px] text-(--color-accent)">
          {loanBadgeText}
        </span>
      }
      meta={
        <>
          {Boolean(transaction.note) && <span>往来借贷</span>}
          {!hideAccountName && <span>{account?.name || '未知账户'}</span>}
        </>
      }
      amount={
        <span
          className={cn(
            'font-mono text-sm font-semibold tracking-tight tabular-nums',
            isInflow ? 'text-(--color-income)' : 'text-(--color-expense)'
          )}
        >
          {isInflow ? `+${formattedAmount}` : `-${formattedAmount}`}
        </span>
      }
    />
  );
};
