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
  const title = transaction.note || '平账校准';
  const diff = transaction.reconcileDiff ?? transaction.amount;
  const isPositive = diff > 0;
  const isNegative = diff < 0;
  const formattedAmount = centsToYuan(Math.abs(diff));
  let displayAmountText = formattedAmount;
  if (isPositive) {
    displayAmountText = `+${formattedAmount}`;
  } else if (isNegative) {
    displayAmountText = `-${formattedAmount}`;
  }
  const dateTimeLabel = formatRowDateTime(transaction.date, transaction.createdAt, showDate);

  return (
    <div
      onClick={onClick}
      className={getBaseRowClass(isFresh, isLastInGroup)}
      data-is-last={isLastInGroup ? 'true' : undefined}
    >
      <div className="mr-3 shrink-0">
        <CategoryBadge
          category={category}
          type="reconcile"
          iconName="scale"
        />
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="truncate text-[13px] leading-tight font-medium text-(--ink-primary)">
            {title}
          </span>
          {Boolean(transaction.note) && (
            <span className="real-stamp px-1 py-0.5 text-[9px] text-(--ink-tertiary)">
              平账
            </span>
          )}
          <PluginSlot name="tx.row.badges" context={{ transaction, category, account }} />
        </div>

        <DotSeparated className="flex items-center gap-1 font-mono text-[11px] text-(--ink-tertiary)">
          <span>{dateTimeLabel}</span>
          {Boolean(transaction.note) && <span>余额校准</span>}
          {!hideAccountName && <span>{account?.name || '未知账户'}</span>}
        </DotSeparated>
      </div>

      <div className="ml-2.5 shrink-0 text-right">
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
      </div>
    </div>
  );
};
