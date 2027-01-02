import React, { Suspense, lazy, useState } from 'react';
import { PaperclipIcon as Paperclip } from '@phosphor-icons/react';
import type { Transaction } from '../../../types/transaction';
import type { Category } from '../../../types/category';
import type { Account } from '../../../types/account';
import { centsToYuan } from '../../../domain/finance/balanceCalculator';
import { getAmortizeConfig } from '../../../domain/finance/amortization';
import { PaperBadge } from '../../ui/PaperBadge';
import { cn } from '../../../utils/cn';
import { useTxRowContext } from '../txRowContextBase';
import { TxRowShell } from './TxRowShell';

const VoucherPreviewModal = lazy(() => import('../VoucherPreviewModal'));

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
  const rowCtx = useTxRowContext();

  const openVoucherPreview = () => {
    if (!transaction.voucher) return;
    if (rowCtx) {
      rowCtx.onPreviewVoucher(transaction.voucher);
    } else {
      setIsVoucherPreviewOpen(true);
    }
  };

  const isIncome = transaction.type === 'income';
  const isExpense = transaction.type === 'expense';
  const amortizeConfig = getAmortizeConfig(transaction);

  const title = transaction.note || category?.name || (isIncome ? '收入' : '支出');
  const hasOffsetOnExpense = isExpense && offsetAmount !== undefined && offsetAmount > 0;
  const netExpenseAmount = hasOffsetOnExpense ? Math.max(0, transaction.amount - offsetAmount) : transaction.amount;
  const formattedAmount = centsToYuan(transaction.amount);
  const formattedNetExpense = centsToYuan(netExpenseAmount);
  const isOffsetIncome = isIncome && Boolean(transaction.offsetTransactionId);

  let offsetIncomeText = '抵扣';
  if (offsetTargetNote) {
    const trimmed = offsetTargetNote.trim();
    offsetIncomeText = `抵扣·${trimmed.length > 6 ? `${trimmed.slice(0, 6)}…` : trimmed}`;
  }

  let offsetExpenseText = '';
  if (hasOffsetOnExpense) {
    offsetExpenseText =
      offsetAmount >= transaction.amount ? '抵扣·全额' : `抵扣·¥${centsToYuan(offsetAmount)}`;
  }

  const amortizeExt = transaction.ext?.amortize as Record<string, unknown> | undefined;
  const fullAmount =
    typeof amortizeExt?.originalTotalAmount === 'number'
      ? amortizeExt.originalTotalAmount
      : transaction.amount;

  return (
    <TxRowShell
      transaction={transaction}
      category={category}
      account={account}
      badgeType={transaction.type}
      badgeIconName={category?.icon}
      title={title}
      isFresh={isFresh}
      isLastInGroup={isLastInGroup}
      showDate={showDate}
      onClick={onClick}
      badges={
        <>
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
                openVoucherPreview();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  openVoucherPreview();
                }
              }}
              title="查看凭证"
            >
              凭证
            </PaperBadge>
          )}
          {hasOffsetOnExpense && (
            <span
              className={cn(
                'real-stamp px-1 py-0.5 text-[9px]',
                offsetAmount >= transaction.amount ? 'text-(--color-income)' : 'text-(--color-expense)'
              )}
            >
              {offsetExpenseText}
            </span>
          )}
          {isExpense && amortizeConfig && (
            <span className="real-stamp px-1 py-0.5 text-[9px] text-(--ink-secondary)">
              {`${amortizeConfig.months}期·共¥${centsToYuan(fullAmount)}`}
            </span>
          )}
          {isOffsetIncome && (
            <span className="real-stamp px-1 py-0.5 text-[9px] text-(--color-income)">
              {offsetIncomeText}
            </span>
          )}
        </>
      }
      meta={
        <>
          {Boolean(transaction.note) && <span>{category?.name || (isIncome ? '收入' : '支出')}</span>}
          {!hideAccountName && <span>{account?.name || '未知账户'}</span>}
          {account?.includeInNetWorth === false && <span>不计收支</span>}
        </>
      }
      amount={
        hasOffsetOnExpense ? (
          <div className="flex flex-col items-end leading-tight">
            <span
              className={cn(
                'tx-row-amount font-mono text-sm font-semibold tracking-tight tabular-nums',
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
              'tx-row-amount font-mono text-sm font-semibold tracking-tight tabular-nums',
              isOffsetIncome && 'text-(--ink-secondary)',
              isIncome && !isOffsetIncome && 'text-(--color-income)',
              !isIncome && 'text-(--color-expense)'
            )}
          >
            {isIncome ? `+${formattedAmount}` : `-${formattedAmount}`}
          </span>
        )
      }
    >
      {!rowCtx && isVoucherPreviewOpen && transaction.voucher && (
        <Suspense fallback={null}>
          <VoucherPreviewModal
            voucher={transaction.voucher}
            onClose={() => setIsVoucherPreviewOpen(false)}
          />
        </Suspense>
      )}
    </TxRowShell>
  );
};
