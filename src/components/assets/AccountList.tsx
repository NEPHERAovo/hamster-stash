import React, { useMemo, useState } from 'react';
import { CaretRightIcon as CaretRight, TrashIcon as Trash2 } from '@phosphor-icons/react';
import type { Account } from '../../types/account';
import { isCreditAccount } from '../../types/account';
import { centsToYuan } from '../../domain/finance/balanceCalculator';
import { toast } from '../../stores/useToastStore';
import { confirmAction } from '../../stores/useConfirmStore';
import { SwipeableRow } from '../ui/SwipeableRow';
import { PaperCard } from '../ui/PaperCard';
import { PaperButton } from '../ui/PaperButton';
import { IconBadge } from '../ui/IconBadge';
import { cn } from '../../utils/cn';

export interface AccountListProps {
  accounts: Account[];
  txCountByAccount?: Map<string, number>;
  onSelectAccount: (account: Account) => void;
  onDeleteAccount?: (account: Account) => void;
  onAddAccount?: () => void;
}

interface SwipeableAccountRowProps {
  account: Account;
  txCount?: number;
  canDelete: boolean;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: () => void;
  onDelete?: () => void;
}

const SwipeableAccountRow: React.FC<SwipeableAccountRowProps> = ({
  account,
  txCount = 0,
  canDelete,
  isOpen,
  onOpenChange,
  onSelect,
  onDelete,
}) => {
  const isCredit = isCreditAccount(account);
  const iconName = account.icon || (isCredit ? 'credit-card' : 'wallet');
  const isNegative = account.balance < 0;
  const availableCreditCents =
    isCredit && account.creditLimit !== undefined
      ? Math.max(0, account.creditLimit + account.balance)
      : undefined;

  const handleDelete = async () => {
    if (!canDelete) {
      toast.error('系统至少需保留一个资金账户');
      return;
    }
    const msg =
      txCount > 0
        ? `该账户下已有 ${txCount} 条交易流水，删除账户将同时清除关联流水，是否确认删除？`
        : `确认删除账户「${account.name}」吗？`;
    const confirmed = await confirmAction({
      title: '删除账户',
      message: msg,
      confirmText: '确认删除',
      isDestructive: true,
    });
    if (confirmed) {
      onDelete?.();
    }
  };

  return (
    <SwipeableRow
      enabled={canDelete}
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      action={{
        label: '删除',
        title: '删除账户',
        icon: <Trash2 className="size-4 stroke-2" />,
        onClick: handleDelete,
      }}
      onClick={onSelect}
      containerClassName="border-b border-dashed border-(--rule-hairline)/60 last:border-b-0"
      className="flex cursor-pointer items-center justify-between px-3.5 py-2.5 hover:bg-(--paper-hover) active:bg-(--paper-sunken)"
    >
      <div className="pointer-events-none mr-2 flex min-w-0 flex-1 items-center gap-2.5">
        <IconBadge icon={iconName} size="md" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-semibold text-(--ink-primary)">
            {account.name}
          </div>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[10px] text-(--ink-tertiary)">
            {account.note && <span>{account.note}</span>}
            {isCredit && account.repaymentDay && (
              <span className="font-semibold text-(--color-accent)">
                {account.repaymentDay}日还款
              </span>
            )}
            {availableCreditCents !== undefined && (
              <span>
                可用额度 ¥{centsToYuan(availableCreditCents)}
              </span>
            )}
            {account.includeInNetWorth === false && (
              <span className="text-(--ink-faint)">
                不计净资产
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="pointer-events-none flex shrink-0 items-center gap-1.5 text-right">
        <span
          className={cn(
            'font-mono text-sm font-semibold tabular-nums',
            isNegative ? 'text-(--color-expense)' : 'text-(--ink-solid)'
          )}
        >
          {isNegative ? `-¥ ${centsToYuan(Math.abs(account.balance))}` : `¥ ${centsToYuan(account.balance)}`}
        </span>
        <CaretRight className="size-3.5 shrink-0 text-(--ink-faint)" />
      </div>
    </SwipeableRow>
  );
};

export const AccountList: React.FC<AccountListProps> = ({
  accounts,
  txCountByAccount,
  onSelectAccount,
  onDeleteAccount,
  onAddAccount,
}) => {
  const canDelete = accounts.length > 1;
  const [openAccountId, setOpenAccountId] = useState<string | null>(null);

  const savingsAccounts = useMemo(
    () => accounts.filter((a) => !isCreditAccount(a)),
    [accounts]
  );
  const creditAccounts = useMemo(
    () => accounts.filter((a) => isCreditAccount(a)),
    [accounts]
  );

  const savingsExcludedCount = useMemo(
    () => savingsAccounts.filter((a) => a.includeInNetWorth === false).length,
    [savingsAccounts]
  );
  const creditExcludedCount = useMemo(
    () => creditAccounts.filter((a) => a.includeInNetWorth === false).length,
    [creditAccounts]
  );

  const savingsTotal = useMemo(
    () => savingsAccounts.reduce((sum, a) => sum + (a.includeInNetWorth === false ? 0 : a.balance), 0),
    [savingsAccounts]
  );

  const creditDebtTotal = useMemo(
    () => creditAccounts.reduce((sum, a) => sum + (a.includeInNetWorth === false ? 0 : Math.min(0, a.balance)), 0),
    [creditAccounts]
  );

  const formattedSavingsTotal =
    savingsTotal < 0 ? `-¥${centsToYuan(Math.abs(savingsTotal))}` : `¥${centsToYuan(savingsTotal)}`;

  const handleDeleteAccount = (acct: Account) => {
    if (openAccountId === acct.id) {
      setOpenAccountId(null);
    }
    onDeleteAccount?.(acct);
  };

  return (
    <div className="w-full space-y-4">
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 px-1 select-none">
          <span className="shrink-0 font-mono text-xs tracking-wider text-(--ink-tertiary) uppercase">
            储蓄账户
          </span>
          <div className="flex min-w-0 items-center gap-2.5 font-mono text-[11px] text-(--ink-faint) tabular-nums">
            <span className="truncate">
              共 {savingsAccounts.length} 项
              {savingsExcludedCount > 0 ? `（${savingsExcludedCount}项不计入）` : ''}
            </span>
            <span className="shrink-0">合计 {formattedSavingsTotal}</span>
          </div>
        </div>

        <PaperCard
          rounded="md"
          padding="none"
          className="overflow-hidden shadow-xs transition-all duration-200 select-none"
        >
          {savingsAccounts.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-6 text-center text-xs text-(--ink-tertiary)">
              <span>暂无储蓄账户</span>
              {onAddAccount && (
                <PaperButton size="xs" variant="secondary" onClick={onAddAccount}>
                  新建账户
                </PaperButton>
              )}
            </div>
          ) : (
            savingsAccounts.map((acct) => (
              <SwipeableAccountRow
                key={acct.id}
                account={acct}
                txCount={txCountByAccount?.get(acct.id) || 0}
                canDelete={canDelete}
                isOpen={openAccountId === acct.id}
                onOpenChange={(open) => setOpenAccountId(open ? acct.id : null)}
                onSelect={() => onSelectAccount(acct)}
                onDelete={() => handleDeleteAccount(acct)}
              />
            ))
          )}
        </PaperCard>
      </div>

      {creditAccounts.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2 px-1 select-none">
            <span className="shrink-0 font-mono text-xs tracking-wider text-(--ink-tertiary) uppercase">
              信用账户
            </span>
            <div className="flex min-w-0 items-center gap-2.5 font-mono text-[11px] text-(--ink-faint) tabular-nums">
              <span className="truncate">
                共 {creditAccounts.length} 项
                {creditExcludedCount > 0 ? `（${creditExcludedCount}项不计入）` : ''}
              </span>
              <span className="shrink-0">欠款 ¥{centsToYuan(Math.abs(creditDebtTotal))}</span>
            </div>
          </div>

          <PaperCard
            rounded="md"
            padding="none"
            className="overflow-hidden shadow-xs transition-all duration-200 select-none"
          >
            {creditAccounts.map((acct) => (
              <SwipeableAccountRow
                key={acct.id}
                account={acct}
                txCount={txCountByAccount?.get(acct.id) || 0}
                canDelete={canDelete}
                isOpen={openAccountId === acct.id}
                onOpenChange={(open) => setOpenAccountId(open ? acct.id : null)}
                onSelect={() => onSelectAccount(acct)}
                onDelete={() => handleDeleteAccount(acct)}
              />
            ))}
          </PaperCard>
        </div>
      )}
    </div>
  );
};

export default AccountList;
