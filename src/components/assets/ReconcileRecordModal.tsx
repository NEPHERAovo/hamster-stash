import React, { useState } from 'react';
import { ScalesIcon as Scale, TrashIcon as Trash2 } from '@phosphor-icons/react';
import type { Account } from '../../types/account';
import type { Transaction } from '../../types/transaction';
import { centsToYuan } from '../../domain/finance/balanceCalculator';
import { confirmAction } from '../../stores/useConfirmStore';
import { toast } from '../../stores/useToastStore';
import { PaperModal } from '../ui/PaperModal';
import { PaperButton } from '../ui/PaperButton';
import { cn } from '../../utils/cn';

export interface ReconcileRecordModalProps {
  transaction: Transaction | null;
  account?: Account | null;
  isOpen: boolean;
  onClose: () => void;
  onDelete: (txId: string) => Promise<void>;
  onReconcileAgain?: (account: Account) => void;
}

export const ReconcileRecordModal: React.FC<ReconcileRecordModalProps> = ({
  transaction,
  account,
  isOpen,
  onClose,
  onDelete,
  onReconcileAgain,
}) => {
  const [isDeleting, setIsDeleting] = useState(false);

  if (!transaction) return null;

  const diff = transaction.reconcileDiff ?? transaction.amount;
  let diffLabel = `¥ ${centsToYuan(0)}`;
  if (diff > 0) {
    diffLabel = `+¥ ${centsToYuan(diff)}`;
  } else if (diff < 0) {
    diffLabel = `-¥ ${centsToYuan(Math.abs(diff))}`;
  }

  const handleDelete = async () => {
    const confirmed = await confirmAction({
      title: '删除平账记录',
      message: '确认删除该笔平账校准记录？账户余额将同步回滚。',
      confirmText: '确认删除',
      isDestructive: true,
    });
    if (!confirmed) return;

    setIsDeleting(true);
    try {
      await onDelete(transaction.id);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '删除失败');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <PaperModal isOpen={isOpen} onClose={onClose} title="平账记录">
      <div className="space-y-4 p-4 select-none">
        <div className="space-y-2 rounded-(--radius-sm) border border-(--rule-hairline) bg-(--paper-sunken)/50 p-3 font-mono text-xs">
          <div className="flex items-center justify-between">
            <span className="text-(--ink-tertiary)">校准差额</span>
            <span
              className={cn(
                'text-base font-bold tabular-nums',
                diff > 0 && 'text-(--color-income)',
                diff < 0 && 'text-(--color-expense)',
                diff === 0 && 'text-(--ink-secondary)'
              )}
            >
              {diffLabel}
            </span>
          </div>
          <div className="flex items-center justify-between border-t border-dashed border-(--rule-hairline)/60 pt-2">
            <span className="text-(--ink-tertiary)">账户</span>
            <span className="font-medium text-(--ink-primary)">
              {account?.name || '已删除账户'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-(--ink-tertiary)">日期</span>
            <span className="text-(--ink-primary) tabular-nums">{transaction.date}</span>
          </div>
          {transaction.note && (
            <div className="flex items-center justify-between gap-3">
              <span className="shrink-0 text-(--ink-tertiary)">备注</span>
              <span className="truncate text-(--ink-secondary)">{transaction.note}</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <PaperButton
            type="button"
            variant="danger"
            size="sm"
            className="flex-1"
            loading={isDeleting}
            leftIcon={<Trash2 className="size-3.5" />}
            onClick={() => {
              void handleDelete();
            }}
          >
            删除记录
          </PaperButton>
          {account && onReconcileAgain && (
            <PaperButton
              type="button"
              variant="secondary"
              size="sm"
              className="flex-1"
              disabled={isDeleting}
              leftIcon={<Scale className="size-3.5" />}
              onClick={() => {
                onClose();
                onReconcileAgain(account);
              }}
            >
              重新平账
            </PaperButton>
          )}
        </div>
      </div>
    </PaperModal>
  );
};

export default ReconcileRecordModal;
