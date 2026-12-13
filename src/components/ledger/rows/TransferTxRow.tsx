import React from 'react';
import type { Transaction } from '../../../types/transaction';
import type { Category } from '../../../types/category';
import type { Account } from '../../../types/account';
import { centsToYuan } from '../../../domain/finance/balanceCalculator';
import { cn } from '../../../utils/cn';
import { TxRowShell } from './TxRowShell';

export interface TransferTxRowProps {
  transaction: Transaction;
  category?: Category;
  account?: Account;
  toAccount?: Account;
  viewingAccountId?: string;
  isFresh?: boolean;
  isLastInGroup?: boolean;
  showDate?: boolean;
  onClick?: () => void;
}

export const TransferTxRow: React.FC<TransferTxRowProps> = ({
  transaction,
  category,
  account,
  toAccount,
  viewingAccountId,
  isFresh = false,
  isLastInGroup = false,
  showDate = false,
  onClick,
}) => {
  const formattedAmount = centsToYuan(transaction.amount);
  const isInbound = Boolean(viewingAccountId && transaction.toAccountId === viewingAccountId);
  const isOutbound = Boolean(viewingAccountId && transaction.accountId === viewingAccountId);
  let amountText = `⇄ ${formattedAmount}`;
  let amountClass = 'text-(--cat-transit)';
  if (isInbound && !isOutbound) {
    amountText = `+${formattedAmount}`;
    amountClass = 'text-(--color-income)';
  } else if (isOutbound && !isInbound) {
    amountText = `-${formattedAmount}`;
    amountClass = 'text-(--color-expense)';
  }

  return (
    <TxRowShell
      transaction={transaction}
      category={category}
      account={account}
      badgeType="transfer"
      badgeIconName="arrow-left-right"
      title={transaction.note || '资金划转'}
      isFresh={isFresh}
      isLastInGroup={isLastInGroup}
      showDate={showDate}
      onClick={onClick}
      badges={
        Boolean(transaction.note) && (
          <span className="real-stamp px-1 py-0.5 text-[9px] text-(--cat-transit)">划转</span>
        )
      }
      meta={
        <span className="inline-flex items-center gap-1">
          <span>{account?.name || '转出账户'}</span>
          <span>→</span>
          <span className="font-medium text-(--ink-secondary)">{toAccount?.name || '转入账户'}</span>
        </span>
      }
      amount={
        <span className={cn('font-mono text-sm font-semibold tracking-tight tabular-nums', amountClass)}>
          {amountText}
        </span>
      }
    />
  );
};
