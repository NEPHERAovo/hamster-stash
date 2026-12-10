import React, { useState } from 'react';
import { PaperclipIcon as Paperclip } from '@phosphor-icons/react';
import type { Transaction } from '../../../types/transaction';
import type { Category } from '../../../types/category';
import type { Account } from '../../../types/account';
import { centsToYuan } from '../../../domain/finance/balanceCalculator';
import { getAmortizeConfig } from '../../../domain/finance/amortization';
import { CategoryBadge } from '../../ui/CategoryBadge';
import { PaperBadge } from '../../ui/PaperBadge';
import { DotSeparated } from '../../ui/DotSeparated';
import { PluginSlot } from '../../../plugin-sdk/components/PluginSlot';
import { VoucherPreviewModal } from '../VoucherPreviewModal';
import { cn } from '../../../utils/cn';
import { formatRowDateTime, getBaseRowClass } from './rowHelpers';

export interface StandardTxRowProps {
  transaction: Transaction;
  category?: Category;
  account?: Account;
  isFresh?: boolean;
  isLastInGroup?: boolean;
  showDate?: boolean;
  hideAccountName?: boolean;
  offsetAmount?: number;
  offsetTargetNote?: string;
  onClick?: () => void;
}

export const StandardTxRow: React.FC<StandardTxRowProps> = ({
  transaction,
  category,
  account,
  isFresh = false,
  isLastInGroup = false,
  showDate = false,
  hideAccountName = false,
  offsetAmount,
  offsetTargetNote,
  onClick,
}) => {
  const [isVoucherPreviewOpen, setIsVoucherPreviewOpen] = useState(false);

  const isIncome = transaction.type === 'income';
  const isExpense = transaction.type === 'expense';
  const amortizeConfig = getAmortizeConfig(transaction);

  const title = transaction.note || category?.name || (isIncome ? '收入' : '支出');
  const hasOffsetOnExpense = isExpense && offsetAmount !== undefined && offsetAmount > 0;
  const netExpenseAmount = hasOffsetOnExpense ? Math.max(0, transaction.amount - offsetAmount) : transaction.amount;
  const formattedAmount = centsToYuan(transaction.amount);
  const formattedNetExpense = centsToYuan(netExpenseAmount);
  const isOffsetIncome = isIncome && Boolean(transaction.offsetTransactionId);
  const dateTimeLabel = formatRowDateTime(transaction.date, transaction.createdAt, showDate);

  const formatOffsetIncomeText = () => {
    if (!offsetTargetNote) return '抵扣';
    const trimmed = offsetTargetNote.trim();
    const truncated = trimmed.length > 6 ? `${trimmed.slice(0, 6)}…` : trimmed;
    return `抵扣·${truncated}`;
  };

  const formatOffsetExpenseText = () => {
    if (offsetAmount === undefined || offsetAmount <= 0) return '';
    if (offsetAmount >= transaction.amount) return '抵扣·全额';
    return `抵扣·¥${centsToYuan(offsetAmount)}`;
  };

  const amortizeExt = transaction.ext?.amortize as Record<string, unknown> | undefined;
  const fullAmount =
    typeof amortizeExt?.originalTotalAmount === 'number'
      ? amortizeExt.originalTotalAmount
      : transaction.amount;

  const amortizeLabel = amortizeConfig
    ? `${amortizeConfig.months}期·共¥${centsToYuan(fullAmount)}`
    : '';

  return (
    <div
      onClick={onClick}
      className={getBaseRowClass(isFresh, isLastInGroup, transaction.isPlanned ? 'opacity-80' : undefined)}
      data-is-last={isLastInGroup ? 'true' : undefined}
    >
      <div className="mr-3 shrink-0">
        <CategoryBadge
          category={category}
          type={transaction.type}
          iconName={category?.icon}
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
          {transaction.isReimbursable && (
            <span className="real-stamp px-1 py-0.5 text-[9px]">
              {transaction.reimburseStatus === 'settled' ? '已报销' : '待报销'}
            </span>
          )}
          {transaction.voucher && (
            <PaperBadge
              variant="warning"
              size="xs"
              interactive={true}
              role="button"
              tabIndex={0}
              icon={<Paperclip className="size-2.5 shrink-0" />}
              onClick={(e) => {
                e.stopPropagation();
                setIsVoucherPreviewOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  setIsVoucherPreviewOpen(true);
                }
              }}
              title="查看凭证"
            >
              凭证
            </PaperBadge>
          )}
          {isExpense && offsetAmount !== undefined && offsetAmount > 0 && (
            <span
              className={cn(
                'real-stamp px-1 py-0.5 text-[9px]',
                offsetAmount >= transaction.amount ? 'text-(--color-income)' : 'text-(--color-expense)'
              )}
            >
              {formatOffsetExpenseText()}
            </span>
          )}
          {isExpense && amortizeConfig && (
            <span className="real-stamp px-1 py-0.5 text-[9px] text-(--ink-secondary)">
              {amortizeLabel}
            </span>
          )}
          {isIncome && transaction.offsetTransactionId && (
            <span className="real-stamp px-1 py-0.5 text-[9px] text-(--color-income)">
              {formatOffsetIncomeText()}
            </span>
          )}
          <PluginSlot name="tx.row.badges" context={{ transaction, category, account }} />
        </div>

        <DotSeparated className="flex items-center gap-1 font-mono text-[11px] text-(--ink-tertiary)">
          <span>{dateTimeLabel}</span>
          {Boolean(transaction.note) && <span>{category?.name || (isIncome ? '收入' : '支出')}</span>}
          {!hideAccountName && <span>{account?.name || '未知账户'}</span>}
          {account?.includeInNetWorth === false && <span>不计收支</span>}
        </DotSeparated>
      </div>

      <div className="ml-2.5 shrink-0 text-right">
        {hasOffsetOnExpense ? (
          <div className="flex flex-col items-end leading-tight">
            <span
              className={cn(
                'font-mono text-sm font-semibold tracking-tight tabular-nums',
                netExpenseAmount === 0 ? 'text-(--ink-tertiary)' : 'text-(--color-expense)'
              )}
            >
              {netExpenseAmount === 0 ? '0.00' : `-${formattedNetExpense}`}
            </span>
            <span className="font-mono text-[10px] text-(--ink-tertiary) tabular-nums">
              原 {formattedAmount}
            </span>
          </div>
        ) : (
          <span
            className={cn(
              'font-mono text-sm font-semibold tracking-tight tabular-nums',
              isOffsetIncome && 'text-(--ink-secondary)',
              isIncome && !isOffsetIncome && 'text-(--color-income)',
              !isIncome && 'text-(--color-expense)'
            )}
          >
            {isIncome ? `+${formattedAmount}` : `-${formattedAmount}`}
          </span>
        )}
      </div>

      {isVoucherPreviewOpen && transaction.voucher && (
        <VoucherPreviewModal
          voucher={transaction.voucher}
          onClose={() => setIsVoucherPreviewOpen(false)}
        />
      )}
    </div>
  );
};
