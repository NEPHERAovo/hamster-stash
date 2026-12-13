import React from 'react';
import type { Transaction } from '../../../types/transaction';
import type { Category } from '../../../types/category';
import type { Account } from '../../../types/account';
import { centsToYuan } from '../../../domain/finance/balanceCalculator';
import { cn } from '../../../utils/cn';
import { TxRowShell } from './TxRowShell';

export interface ReconcileTxRowProps {
  transaction: Transaction;
  category?: Category;
  account?: Account;
  isFresh?: boolean;
  isLastInGroup?: boolean;
  showDate?: boolean;
  hideAccountName?: boolean;
  onClick?: () => void;
}

export const ReconcileTxRow: React.FC<ReconcileTxRowProps> = ({
  transaction,
  category,
  account,
  isFresh = false,
  isLastInGroup = false,
  showDate = false,
  hideAccountName = false,
  onClick,
}) => {
  const diff = transaction.reconcileDiff ?? transaction.amount;
  const isPositive = diff > 0;
  const isNegative = diff < 0;
  const formattedAmount = centsToYuan(Math.abs(diff));
  let displayAmountText = formattedAmount;
  if (isPositive) displayAmountText = `+${formattedAmount}`;
  else if (isNegative) displayAmountText = `-${formattedAmount}`;

  return (
    <TxRowShell
      transaction={transaction}
      category={category}
      account={account}
      badgeType="reconcile"
      badgeIconName="scale"
      title={transaction.note || '平账校准'}
      isFresh={isFresh}
      isLastInGroup={isLastInGroup}
      showDate={showDate}
      dimPlanned={false}
      onClick={onClick}
      badges={
        Boolean(transaction.note) && (
          <span className="real-stamp px-1 py-0.5 text-[9px] text-(--ink-tertiary)">平账</span>
        )
      }
      meta={
        <>
          {Boolean(transaction.note) && <span>余额校准</span>}
          {!hideAccountName && <span>{account?.name || '未知账户'}</span>}
        </>
      }
      amount={
        <span
          className={cn(
            'font-mono text-sm font-semibold tracking-tight tabular-nums',
            isPositive && 'text-(--color-income)',
            isNegative && 'text-(--color-expense)',
            !isPositive && !isNegative && 'text-(--ink-tertiary)'
          )}
        >
          {displayAmountText}
        </span>
      }
    />
  );
};
