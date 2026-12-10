import React, { useState, useEffect } from 'react';
import {
  ArrowsLeftRightIcon as ArrowLeftRight,
  TrashIcon as Trash2,
} from '@phosphor-icons/react';
import { PaperModal } from '../ui/PaperModal';
import { PaperButton } from '../ui/PaperButton';
import { PaperChip } from '../ui/PaperChip';
import { IosHapticSwitchOverlay } from '../ui/IosHapticSwitchOverlay';
import { triggerHaptic } from '../../utils/haptics';
import { PaperIconButton } from '../ui/PaperIconButton';
import { PaperSelect } from '../ui/PaperSelect';
import { PaperInput } from '../ui/PaperInput';
import { AmountInput } from '../ui/AmountInput';
import { PaperDateField } from '../ui/PaperDateField';
import { isCreditAccount, type Account } from '../../types/account';
import type { Transaction } from '../../types/transaction';
import { centsToYuan, yuanToCents } from '../../domain/finance/balanceCalculator';
import { todayDate } from '../../utils/date';
import { toast } from '../../stores/useToastStore';
import { confirmAction } from '../../stores/useConfirmStore';
import { cn } from '../../utils/cn';

export interface TransferModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: Account[];
  editingTransaction?: Transaction | null;
  defaultFromAccountId?: string;
  defaultToAccountId?: string;
  onConfirm: (input: {
    fromAccountId: string;
    toAccountId: string;
    amountCents: number;
    date: string;
    note?: string;
  }) => Promise<void>;
  onDelete?: (txId: string) => Promise<void>;
}

export const TransferModal: React.FC<TransferModalProps> = ({
  isOpen,
  onClose,
  accounts,
  editingTransaction,
  defaultFromAccountId,
  defaultToAccountId,
  onConfirm,
  onDelete,
}) => {
  const isEditing = Boolean(editingTransaction);
  const [fromAccountId, setFromAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [amountYuan, setAmountYuan] = useState('');
  const [dateStr, setDateStr] = useState(todayDate());
  const [note, setNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    if (editingTransaction && editingTransaction.type === 'transfer') {
      setFromAccountId(editingTransaction.accountId);
      setToAccountId(editingTransaction.toAccountId || '');
      setAmountYuan(centsToYuan(editingTransaction.amount));
      setDateStr(editingTransaction.date || todayDate());
      setNote(editingTransaction.note || '');
    } else {
      const activeAccounts = accounts.filter((a) => !a.isArchived);
      const initialFrom =
        defaultFromAccountId ||
        activeAccounts[0]?.id ||
        '';
      const initialTo =
        defaultToAccountId ||
        activeAccounts.find((a) => a.id !== initialFrom)?.id ||
        '';

      setFromAccountId(initialFrom);
      setToAccountId(initialTo);
      setAmountYuan('');
      setDateStr(todayDate());
      setNote('');
    }
  }, [isOpen, editingTransaction, defaultFromAccountId, defaultToAccountId, accounts]);

  const handleSwapAccounts = () => {
    setFromAccountId(toAccountId);
    setToAccountId(fromAccountId);
  };

  const handleSubmit = async (e?: React.SyntheticEvent) => {
    e?.preventDefault();
    if (!fromAccountId || !toAccountId) {
      toast.error('请选择转出与转入账户');
      return;
    }
    if (fromAccountId === toAccountId) {
      toast.error('转入账户与转出账户不能相同');
      return;
    }
    const cents = yuanToCents(amountYuan || '0');
    if (cents <= 0) {
      toast.error('转账金额必须大于 0');
      return;
    }

    setIsSubmitting(true);
    try {
      await onConfirm({
        fromAccountId,
        toAccountId,
        amountCents: cents,
        date: dateStr || todayDate(),
        note: note.trim() || undefined,
      });
      triggerHaptic('confirm');
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '划转保存失败');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!editingTransaction || !onDelete) return;
    const confirmed = await confirmAction({
      title: '删除转账记录',
      message: '确定要删除此笔转账记录吗？删除后相关账户的余额将自动回滚恢复。',
      confirmText: '确认删除',
      isDestructive: true,
    });
    if (confirmed) {
      setIsSubmitting(true);
      try {
        await onDelete(editingTransaction.id);
        onClose();
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '删除失败');
      } finally {
        setIsSubmitting(false);
      }
    }
  };

  const selectableAccounts = accounts.filter(
    (a) =>
      !a.isArchived ||
      (editingTransaction &&
        (a.id === editingTransaction.accountId || a.id === editingTransaction.toAccountId))
  );

  const fromAccount = selectableAccounts.find((a) => a.id === fromAccountId);
  const toAccount = selectableAccounts.find((a) => a.id === toAccountId);
  const transferCents = yuanToCents(amountYuan || '0');
  const isCreditRepayment = Boolean(
    !isEditing && toAccount && isCreditAccount(toAccount) && toAccount.balance < 0
  );
  const creditDebtCents = isCreditRepayment && toAccount ? Math.abs(toAccount.balance) : 0;

  const formatSignedBal = (cents: number) =>
    cents < 0 ? `-¥${centsToYuan(Math.abs(cents))}` : `¥${centsToYuan(cents)}`;

  const handleFromAccountChange = (nextFrom: string) => {
    if (nextFrom === toAccountId) {
      setToAccountId(fromAccountId);
    }
    setFromAccountId(nextFrom);
  };

  const handleToAccountChange = (nextTo: string) => {
    if (nextTo === fromAccountId) {
      setFromAccountId(toAccountId);
    }
    setToAccountId(nextTo);
  };

  const fromAfterCents = fromAccount ? fromAccount.balance - transferCents : undefined;
  const toAfterCents = toAccount ? toAccount.balance + transferCents : undefined;
  const isFromOverdraft = Boolean(
    fromAccount && !isCreditAccount(fromAccount) && transferCents > 0 && (fromAfterCents ?? 0) < 0
  );

  let modalTitle = '资金划转';
  if (isEditing) {
    modalTitle = '编辑资金划转';
  } else if (isCreditRepayment) {
    modalTitle = '账户还款';
  }

  let confirmBtnLabel = '确认划转';
  if (isEditing) {
    confirmBtnLabel = '更新划转';
  } else if (isCreditRepayment) {
    confirmBtnLabel = '确认还款';
  }

  return (
    <PaperModal
      isOpen={isOpen}
      onClose={onClose}
      title={modalTitle}
    >
      <form onSubmit={handleSubmit} className="space-y-4 p-4 select-none">
        <div className="flex items-start justify-between gap-2.5 rounded-(--radius-md) border border-(--rule-hairline) bg-(--paper-sunken) p-3">
          <div className="min-w-0 flex-1">
            <label className="mb-1 block font-mono text-[10px] tracking-wider text-(--ink-tertiary) uppercase">
              转出账户
            </label>
            <PaperSelect
              value={fromAccountId}
              onChange={(e) => handleFromAccountChange(e.target.value)}
            >
              {selectableAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </PaperSelect>
            {fromAccount && (
              <div className="mt-1 truncate font-mono text-[10px] text-(--ink-tertiary) tabular-nums">
                <span>{formatSignedBal(fromAccount.balance)}</span>
                {transferCents > 0 && fromAfterCents !== undefined && (
                  <span className={cn(isFromOverdraft && 'font-semibold text-(--color-expense)')}>
                    {' → '}
                    {formatSignedBal(fromAfterCents)}
                  </span>
                )}
              </div>
            )}
          </div>

          <PaperIconButton
            icon={ArrowLeftRight}
            size="md"
            variant="surface"
            rounded="full"
            onClick={handleSwapAccounts}
            title="互换转出与转入账户"
            aria-label="互换转出与转入账户"
            className="mt-5"
          />

          <div className="min-w-0 flex-1">
            <label className="mb-1 block font-mono text-[10px] tracking-wider text-(--ink-tertiary) uppercase">
              转入账户
            </label>
            <PaperSelect
              value={toAccountId}
              onChange={(e) => handleToAccountChange(e.target.value)}
            >
              {selectableAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </PaperSelect>
            {toAccount && (
              <div className="mt-1 truncate font-mono text-[10px] text-(--ink-tertiary) tabular-nums">
                <span>{formatSignedBal(toAccount.balance)}</span>
                {transferCents > 0 && toAfterCents !== undefined && (
                  <span className="text-(--color-income)">
                    {' → '}
                    {formatSignedBal(toAfterCents)}
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label className="font-mono text-xs text-(--ink-tertiary)">
              {isCreditRepayment ? '还款金额' : '划转金额'}
            </label>
            {isCreditRepayment && creditDebtCents > 0 && (
              <PaperChip
                size="sm"
                variant="income"
                selected={transferCents === creditDebtCents}
                onClick={() => setAmountYuan(centsToYuan(creditDebtCents))}
              >
                还清欠款 ¥{centsToYuan(creditDebtCents)}
              </PaperChip>
            )}
          </div>
          <AmountInput
            value={amountYuan}
            onChange={setAmountYuan}
            placeholder="0.00"
            variant="surface"
            size="lg"
            aria-label="划转金额"
          />
        </div>

        <div className="space-y-1.5">
          <label className="font-mono text-xs text-(--ink-tertiary)">划转日期</label>
          <PaperDateField
            variant="secondary"
            size="md"
            iconPosition="right"
            value={dateStr}
            onChange={setDateStr}
          />
        </div>

        <div className="space-y-1.5">
          <label className="font-mono text-xs text-(--ink-tertiary)">划转备注</label>
          <PaperInput
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="添加备注"
            maxLength={30}
          />
        </div>

        <div className="flex items-center gap-2 pt-2">
          {isEditing && onDelete && (
            <PaperButton
              type="button"
              variant="danger"
              size="icon"
              onClick={handleDelete}
              disabled={isSubmitting}
              title="删除此笔划转"
              leftIcon={<Trash2 className="stroke-1.8 size-4" />}
            />
          )}

          <PaperButton
            type="button"
            variant="ghost"
            onClick={onClose}
            className="flex-1"
            disabled={isSubmitting}
          >
            取消
          </PaperButton>

          <div className="relative flex-1">
            <PaperButton
              type="submit"
              variant="ink"
              fullWidth
              loading={isSubmitting}
              disabled={!amountYuan || parseFloat(amountYuan) <= 0 || fromAccountId === toAccountId}
            >
              {confirmBtnLabel}
            </PaperButton>
            <IosHapticSwitchOverlay
              disabled={isSubmitting || !amountYuan || parseFloat(amountYuan) <= 0 || fromAccountId === toAccountId}
              onTrigger={() => {
                void handleSubmit();
              }}
            />
          </div>
        </div>
      </form>
    </PaperModal>
  );
};

export default TransferModal;
