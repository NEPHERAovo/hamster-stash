import React from 'react';
import type { Transaction, TransactionType } from '../../../types/transaction';
import type { Category } from '../../../types/category';
import type { Account } from '../../../types/account';
import { CategoryBadge } from '../../ui/CategoryBadge';
import { DotSeparated } from '../../ui/DotSeparated';
import { PluginSlot } from '../../../plugin-sdk/components/PluginSlot';
import { useTxRowContext } from '../txRowContextBase';
import { formatRowDateTime, getBaseRowClass } from './rowHelpers';

export interface TxRowShellProps {
  transaction: Transaction;
  category?: Category;
  account?: Account;
  badgeType: TransactionType;
  badgeIconName?: string;
  title: string;
  badges?: React.ReactNode;
  meta: React.ReactNode;
  amount: React.ReactNode;
  isFresh?: boolean;
  isLastInGroup?: boolean;
  showDate?: boolean;
  dimPlanned?: boolean;
  onClick?: () => void;
  children?: React.ReactNode;
}

export const TxRowShell: React.FC<TxRowShellProps> = ({
  transaction,
  category,
  account,
  badgeType,
  badgeIconName,
  title,
  badges,
  meta,
  amount,
  isFresh = false,
  isLastInGroup = false,
  showDate = false,
  dimPlanned = true,
  onClick,
  children,
}) => {
  const dateTimeLabel = formatRowDateTime(transaction.date, transaction.createdAt, showDate);
  const rowCtx = useTxRowContext();

  const renderBadgeSlots = () => {
    if (!rowCtx) {
      return <PluginSlot name="tx.row.badges" context={{ transaction, category, account }} />;
    }
    if (rowCtx.badgeSlots.length === 0) return null;
    return rowCtx.badgeSlots.map((slot, index) => (
      <React.Fragment key={`${slot.pluginId}_tx.row.badges_${index}`}>
        {slot.render({ transaction, category, account })}
      </React.Fragment>
    ));
  };

  return (
    <div
      onClick={onClick}
      className={getBaseRowClass(
        isFresh,
        isLastInGroup,
        dimPlanned && transaction.isPlanned ? 'opacity-80' : undefined
      )}
      data-is-last={isLastInGroup ? 'true' : undefined}
    >
      <div className="mr-3 shrink-0">
        <CategoryBadge category={category} type={badgeType} iconName={badgeIconName} />
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="tx-row-title truncate text-[13px] leading-tight font-medium text-(--ink-primary)">
            {title}
          </span>
          {dimPlanned && transaction.isPlanned && (
            <span className="real-stamp stamp-muted px-1 py-0.5 text-[9px]">待入账</span>
          )}
          {badges}
          {renderBadgeSlots()}
        </div>

        <DotSeparated className="flex items-center gap-1 font-mono text-[11px] text-(--ink-tertiary)">
          <span>{dateTimeLabel}</span>
          {meta}
        </DotSeparated>
      </div>

      <div className="ml-2.5 shrink-0 text-right">{amount}</div>

      {children}
    </div>
  );
};
