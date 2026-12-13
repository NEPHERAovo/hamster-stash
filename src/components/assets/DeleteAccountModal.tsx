import React, { useEffect, useMemo, useState } from 'react';
import {
  CreditCardIcon as CreditCard,
  WalletIcon as Wallet,
} from '@phosphor-icons/react';
import { PaperModal } from '../ui/PaperModal';
import { PaperButton } from '../ui/PaperButton';
import { PaperChip } from '../ui/PaperChip';
import { SegToggle } from '../ui/SegToggle';
import { IconBadge } from '../ui/IconBadge';
import { IosHapticSwitchOverlay } from '../ui/IosHapticSwitchOverlay';
import { isCreditAccount, type Account } from '../../types/account';
import type { Transaction } from '../../types/transaction';
import type { DeleteAccountOptions } from '../../domain/account/accountService';
import { centsToYuan } from '../../domain/finance/balanceCalculator';
import { toast } from '../../stores/useToastStore';
import { cn } from '../../utils/cn';

export interface DeleteAccountModalProps {
  isOpen: boolean;
  account: Account | null;
  accounts: Account[];
  transactions: Transaction[];
  onClose: () => void;
  onConfirm: (options: DeleteAccountOptions) => Promise<void>;
}

type DeleteMode = 'migrate' | 'delete';

export const DeleteAccountModal: React.FC<DeleteAccountModalProps> = ({
  isOpen,
  account,
  accounts,
  transactions,
  onClose,
  onConfirm,
}) => {
  const [mode, setMode] = useState<DeleteMode>('migrate');
  const [targetAccountId, setTargetAccountId] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const targetCandidates = useMemo(() => {
    if (!account) return [];
    const others = accounts.filter((a) => a.id !== account.id);
    const activeOthers = others.filter((a) => !a.isArchived);
    return activeOthers.length > 0 ? activeOthers : others;
  }, [account, accounts]);

  const relatedTxs = useMemo(() => {
    if (!account) return [];
    return transactions.filter((t) => t.accountId === account.id || t.toAccountId === account.id);
  }, [account, transactions]);

  const internalTransferCount = useMemo(() => {
    if (!account || !targetAccountId) return 0;
    return relatedTxs.filter(
      (t) =>
        t.type === 'transfer' &&
        ((t.accountId === account.id && t.toAccountId === targetAccountId) ||
          (t.accountId === targetAccountId && t.toAccountId === account.id))
    ).length;
  }, [account, relatedTxs, targetAccountId]);

  useEffect(() => {
    if (!isOpen || !account) return;
    setMode(targetCandidates.length > 0 ? 'migrate' : 'delete');
    setTargetAccountId(targetCandidates[0]?.id || '');
    setIsSubmitting(false);
  }, [isOpen, account, targetCandidates]);

  if (!account) return null;

  const isCredit = isCreditAccount(account);
  const iconName = account.icon || (isCredit ? 'credit-card' : 'wallet');
  const isNegative = account.balance < 0;
  const formattedAccountBal = isNegative
    ? `-¥${centsToYuan(Math.abs(account.balance))}`
    : `¥${centsToYuan(account.balance)}`;

  const handleConfirm = async () => {
    if (isSubmitting) return;
    if (mode === 'migrate' && !targetAccountId) {
      toast.error('请选择目标账户');
      return;
    }

    setIsSubmitting(true);
    try {
      const options: DeleteAccountOptions =
        mode === 'migrate'
          ? { migrateToAccountId: targetAccountId }
          : { force: true };
      await onConfirm(options);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '删除账户失败');
    } finally {
      setIsSubmitting(false);
    }
  };

  const confirmDisabled = isSubmitting || (mode === 'migrate' && !targetAccountId);
  const confirmLabel = mode === 'migrate' ? '转移并删除' : '确认删除';

  return (
    <PaperModal
      isOpen={isOpen}
      onClose={onClose}
      title="删除账户"
    >
      <div className="space-y-4 p-4 select-none">
        <div className="flex items-center justify-between gap-2.5 rounded-(--radius-md) border border-(--rule-hairline) bg-(--paper-sunken)/50 px-3 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <IconBadge icon={iconName} size="sm" />
            <div className="min-w-0">
              <div className="truncate text-[13px] font-semibold text-(--ink-primary)">
                {account.name}
              </div>
              <div className="font-mono text-[11px] text-(--ink-tertiary) tabular-nums">
                {relatedTxs.length} 笔账单
              </div>
            </div>
          </div>
          <span
            className={cn(
              'shrink-0 font-mono text-sm font-semibold tabular-nums',
              isNegative ? 'text-(--color-expense)' : 'text-(--ink-solid)'
            )}
          >
            {formattedAccountBal}
          </span>
        </div>

        <SegToggle
          options={[
            { value: 'migrate', label: '转移账单' },
            { value: 'delete', label: '不转移，一并删除' },
          ]}
          value={mode}
          onChange={(next) => setMode(next as DeleteMode)}
          size="sm"
        />

        {mode === 'migrate' ? (
          <div className="picker-fade-enter space-y-2">
            <label className="block font-mono text-xs text-(--ink-tertiary)">目标账户</label>
            <div className="flex max-h-36 flex-wrap items-center gap-1.5 overflow-y-auto">
              {targetCandidates.map((candidate) => {
                const candidateCredit = isCreditAccount(candidate);
                const isSelected = targetAccountId === candidate.id;
                const formattedBal =
                  candidate.balance < 0
                    ? `-¥${centsToYuan(Math.abs(candidate.balance))}`
                    : `¥${centsToYuan(candidate.balance)}`;
                let balanceToneClass = 'text-(--ink-tertiary)';
                if (candidate.balance > 0) {
                  balanceToneClass = 'text-(--color-income)';
                } else if (candidate.balance < 0) {
                  balanceToneClass = 'text-(--color-expense)';
                }

                return (
                  <PaperChip
                    key={candidate.id}
                    variant="tinted"
                    selected={isSelected}
                    leftIcon={
                      candidateCredit ? (
                        <CreditCard
                          className={cn(
                            'size-3 shrink-0',
                            isSelected ? 'text-(--color-accent)' : 'opacity-75'
                          )}
                        />
                      ) : (
                        <Wallet
                          className={cn(
                            'size-3 shrink-0',
                            isSelected ? 'text-(--color-accent)' : 'opacity-75'
                          )}
                        />
                      )
                    }
                    onClick={() => setTargetAccountId(candidate.id)}
                    className="max-w-full"
                  >
                    <span className="max-w-24 truncate">{candidate.name}</span>
                    <span
                      className={cn(
                        'ml-1 font-mono text-[10px] font-medium tabular-nums',
                        balanceToneClass
                      )}
                    >
                      {formattedBal}
                    </span>
                  </PaperChip>
                );
              })}
            </div>

            {internalTransferCount > 0 && (
              <div className="font-mono text-[11px] text-(--ink-tertiary)">
                含 {internalTransferCount} 笔与目标账户的互转记录将自动移除
              </div>
            )}
          </div>
        ) : (
          <div className="picker-fade-enter rounded-(--radius-sm) border border-(--color-expense)/30 bg-(--color-expense-bg) px-3 py-2.5 text-xs text-(--color-expense)">
            删除后将一并清除该账户下的 {relatedTxs.length} 笔账单
          </div>
        )}

        <div className="flex items-center gap-2 pt-1">
          <PaperButton
            type="button"
            variant="sunken"
            className="flex-1"
            onClick={onClose}
            disabled={isSubmitting}
          >
            取消
          </PaperButton>
          <div className="relative flex-1">
            <PaperButton
              type="button"
              variant="danger"
              fullWidth
              haptic="warning"
              loading={isSubmitting}
              disabled={confirmDisabled}
              onClick={() => {
                void handleConfirm();
              }}
            >
              {confirmLabel}
            </PaperButton>
            <IosHapticSwitchOverlay
              disabled={confirmDisabled}
              onTrigger={() => {
                void handleConfirm();
              }}
            />
          </div>
        </div>
      </div>
    </PaperModal>
  );
};

export default DeleteAccountModal;
