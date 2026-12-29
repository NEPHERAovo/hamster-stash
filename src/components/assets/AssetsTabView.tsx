import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { GearIcon as Settings, PencilSimpleIcon as Pencil } from '@phosphor-icons/react';
import { PageHeader, SubPageBackButton, SubPageShell } from '../layout';
import { NetWorthHeader } from './NetWorthHeader';
import { NetWorthTrendCard } from './NetWorthTrendCard';
import { AccountList } from './AccountList';
import { AccountDetailSubPage } from './AccountDetailSubPage';
import { CreateAccountModal } from './CreateAccountModal';
import { DeleteAccountModal } from './DeleteAccountModal';
import { LoanChainModal } from './LoanChainModal';

const SettingsSubPage = lazy(() => import('../settings/SettingsSubPage'));
import { PaperButton } from '../ui/PaperButton';
import { PaperIconButton } from '../ui/PaperIconButton';
import { useAccountStore } from '../../stores/useAccountStore';
import { useCategoryStore } from '../../stores/useCategoryStore';
import { useLedgerStore } from '../../stores/useLedgerStore';
import { useOverlayStore } from '../../stores/useOverlayStore';
import { useSyncStore } from '../../stores/useSyncStore';
import { confirmAction } from '../../stores/useConfirmStore';
import { toast } from '../../stores/useToastStore';
import {
  createAccountAndRefresh,
  deleteAccountAndRefresh,
  toggleAccountAutoRepayAndRefresh,
  toggleAccountIncludeInNetWorthAndRefresh,
  updateAccountAndRefresh,
} from '../../stores/appCoordinator';
import { getIncludedNetWorthAccountIds } from '../../domain/finance/balanceCalculator';
import type { DeleteAccountOptions } from '../../domain/account/accountService';
import type { PendingSettlementSummary } from '../../domain/transaction/transactionService';
import type { Account } from '../../types/account';
import type { Category } from '../../types/category';
import type { Transaction } from '../../types/transaction';
import { currentYearMonth } from '../../utils/date';

export interface AssetsTabViewProps {
  active: boolean;
  createAccountTrigger: number;
}

interface AssetsTabContentProps extends AssetsTabViewProps {
  accounts: Account[];
  categories: Category[];
  transactions: Transaction[];
  settlementSummary: PendingSettlementSummary;
  pendingSyncReviewCount: number;
  openTransaction: (tx: Transaction, allTransactions: Transaction[]) => void;
  openTransferForAccount: (account: Account, allAccounts: Account[]) => void;
  openReconcileModal: (accountId: string) => void;
}

const AssetsTabContent = React.memo<AssetsTabContentProps>(
  ({
    active,
    createAccountTrigger,
    accounts,
    categories,
    transactions,
    settlementSummary,
    pendingSyncReviewCount,
    openTransaction,
    openTransferForAccount,
    openReconcileModal,
  }) => {
  const scrollRef = useRef<HTMLDivElement>(null);

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [activeDetailAccountId, setActiveDetailAccountId] = useState<string | null>(null);
  const [isCreateAccountOpen, setIsCreateAccountOpen] = useState(false);
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [deletingAccountId, setDeletingAccountId] = useState<string | null>(null);
  const [isLoanHubOpen, setIsLoanHubOpen] = useState(false);

  const lastTriggerRef = useRef(createAccountTrigger);
  useEffect(() => {
    if (createAccountTrigger !== lastTriggerRef.current) {
      lastTriggerRef.current = createAccountTrigger;
      setIsCreateAccountOpen(true);
    }
  }, [createAccountTrigger]);

  const todayMonth = currentYearMonth();
  const includedAccountIds = useMemo(() => getIncludedNetWorthAccountIds(accounts), [accounts]);

  const totalNetWorth = useMemo(() => {
    let totalAccountsNetWorth = 0;
    for (const cur of accounts) {
      if (includedAccountIds.has(cur.id)) totalAccountsNetWorth += cur.balance;
    }
    return (
      totalAccountsNetWorth +
      (settlementSummary?.lendPendingAmount || 0) -
      (settlementSummary?.borrowPendingAmount || 0)
    );
  }, [accounts, includedAccountIds, settlementSummary]);

  const currentDetailAccount = useMemo(
    () => (activeDetailAccountId ? accounts.find((a) => a.id === activeDetailAccountId) ?? null : null),
    [activeDetailAccountId, accounts]
  );
  const [cachedDetailAccount, setCachedDetailAccount] = useState<Account | null>(null);
  if (currentDetailAccount && currentDetailAccount !== cachedDetailAccount) {
    setCachedDetailAccount(currentDetailAccount);
  }
  const displayDetailAccount = currentDetailAccount ?? cachedDetailAccount;

  const editingAccount = useMemo(
    () => (editingAccountId ? accounts.find((a) => a.id === editingAccountId) ?? null : null),
    [editingAccountId, accounts]
  );

  const deletingAccount = useMemo(
    () => (deletingAccountId ? accounts.find((a) => a.id === deletingAccountId) ?? null : null),
    [deletingAccountId, accounts]
  );

  const executeDeleteAccount = async (accountId: string, options: DeleteAccountOptions) => {
    await deleteAccountAndRefresh(accountId, options);
    if (activeDetailAccountId === accountId) {
      setActiveDetailAccountId(null);
    }
    setDeletingAccountId(null);
  };

  const handleRequestDeleteAccount = async (acct: Account) => {
    if (accounts.length <= 1) {
      toast.error('系统至少需保留一个资金账户');
      return;
    }
    const hasTransactions = transactions.some(
      (t) => t.accountId === acct.id || t.toAccountId === acct.id
    );
    if (hasTransactions) {
      setDeletingAccountId(acct.id);
      return;
    }
    const confirmed = await confirmAction({
      title: '删除账户',
      message: `确认删除账户「${acct.name}」吗？`,
      confirmText: '确认删除',
      isDestructive: true,
    });
    if (confirmed) {
      try {
        await executeDeleteAccount(acct.id, { force: true });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '删除账户失败');
      }
    }
  };

  const settingsLabel =
    pendingSyncReviewCount > 0
      ? `设置（${pendingSyncReviewCount} 项同步变更待确认）`
      : '设置';

  return (
    <div
      data-tab-panel-active={active ? 'true' : 'false'}
      className={active ? 'flex min-h-0 w-full flex-1 flex-col overflow-hidden' : 'hidden'}
    >
      <div className="tab-header-enter w-full">
        <PageHeader
          title="Assets"
          modernTitle="资产"
          onDoubleClick={() => scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
          rightAction={
            <div className="relative">
              <PaperIconButton
                icon={Settings}
                size="md"
                variant="surface"
                onClick={() => setIsSettingsOpen(true)}
                title={settingsLabel}
                aria-label={settingsLabel}
              />
              {pendingSyncReviewCount > 0 && (
                <span
                  className="pointer-events-none absolute top-0.5 right-0.5 size-2 rounded-full bg-(--color-expense) ring-2 ring-(--paper-base)"
                  aria-hidden="true"
                />
              )}
            </div>
          }
        />
      </div>

      <div
        ref={scrollRef}
        className="main-scroll-content min-h-0 w-full flex-1 overflow-x-hidden overflow-y-auto overscroll-contain p-0"
      >
        <div className="tab-page-enter w-full">
          <div className="space-y-3.5 px-4 pt-2">
            <div className="tab-stagger-1 w-full">
              <NetWorthHeader
                netWorthCents={totalNetWorth}
                summary={settlementSummary}
                onClickLoanHub={() => setIsLoanHubOpen(true)}
              />
            </div>

            {accounts.length > 0 && (
              <div className="tab-stagger-2 w-full">
                <NetWorthTrendCard
                  accounts={accounts}
                  transactions={transactions}
                  targetEndMonth={todayMonth}
                />
              </div>
            )}

            <div className="tab-stagger-3 w-full">
              <AccountList
                accounts={accounts}
                onSelectAccount={(acct) => setActiveDetailAccountId(acct.id)}
                onDeleteAccount={handleRequestDeleteAccount}
                onAddAccount={() => setIsCreateAccountOpen(true)}
              />
            </div>
          </div>
        </div>
      </div>

      <SubPageShell
        isOpen={Boolean(currentDetailAccount)}
        onClose={() => setActiveDetailAccountId(null)}
        header={
          <PageHeader
            title={displayDetailAccount?.name || ''}
            centerTitle={true}
            leftAction={<SubPageBackButton label="资产" />}
            rightAction={
              displayDetailAccount ? (
                <PaperButton
                  variant="secondary"
                  size="compact"
                  leftIcon={<Pencil className="size-3.5" />}
                  onClick={() => setEditingAccountId(displayDetailAccount.id)}
                  title="编辑账户"
                >
                  编辑
                </PaperButton>
              ) : undefined
            }
          />
        }
      >
        {displayDetailAccount && (
          <AccountDetailSubPage
            account={displayDetailAccount}
            transactions={transactions}
            categories={categories}
            accounts={accounts}
            onEditAccount={() => setEditingAccountId(displayDetailAccount.id)}
            onOpenReconcile={() => openReconcileModal(displayDetailAccount.id)}
            onOpenTransfer={(acct) => openTransferForAccount(acct, accounts)}
            onToggleIncludeInNetWorth={(acct, nextValue) =>
              toggleAccountIncludeInNetWorthAndRefresh(acct.id, nextValue)
            }
            onToggleAutoRepay={(acct, nextValue) =>
              toggleAccountAutoRepayAndRefresh(acct.id, nextValue)
            }
            onDeleteAccount={handleRequestDeleteAccount}
            onSelectTransaction={(tx) => openTransaction(tx, transactions)}
          />
        )}
      </SubPageShell>

      <SubPageShell
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        header={
          <PageHeader
            title="设置"
            centerTitle={true}
            leftAction={<SubPageBackButton label="资产" />}
          />
        }
      >
        <Suspense fallback={null}>
          <SettingsSubPage />
        </Suspense>
      </SubPageShell>

      <LoanChainModal
        isOpen={isLoanHubOpen}
        onClose={() => setIsLoanHubOpen(false)}
        onSelectTransaction={(tx) => openTransaction(tx, transactions)}
      />

      <CreateAccountModal
        isOpen={isCreateAccountOpen || Boolean(editingAccount)}
        editingAccount={editingAccount}
        accounts={accounts}
        onClose={() => {
          setIsCreateAccountOpen(false);
          setEditingAccountId(null);
        }}
        onSubmit={async (input) => {
          await createAccountAndRefresh(input);
        }}
        onUpdate={async (id, patch) => {
          await updateAccountAndRefresh(id, patch);
        }}
      />

      <DeleteAccountModal
        isOpen={Boolean(deletingAccount)}
        account={deletingAccount}
        accounts={accounts}
        transactions={transactions}
        onClose={() => setDeletingAccountId(null)}
        onConfirm={async (options) => {
          if (!deletingAccount) return;
          await executeDeleteAccount(deletingAccount.id, options);
        }}
      />
    </div>
  );
  },
  (prev, next) => {
    if (!prev.active && !next.active) return true;
    return (
      prev.active === next.active &&
      prev.createAccountTrigger === next.createAccountTrigger &&
      prev.accounts === next.accounts &&
      prev.categories === next.categories &&
      prev.transactions === next.transactions &&
      prev.settlementSummary === next.settlementSummary &&
      prev.pendingSyncReviewCount === next.pendingSyncReviewCount &&
      prev.openTransaction === next.openTransaction &&
      prev.openTransferForAccount === next.openTransferForAccount &&
      prev.openReconcileModal === next.openReconcileModal
    );
  }
);

export const AssetsTabView: React.FC<AssetsTabViewProps> = ({
  active,
  createAccountTrigger,
}) => {
  const accounts = useAccountStore((s) => s.accounts);
  const categories = useCategoryStore((s) => s.categories);
  const transactions = useLedgerStore((s) => s.transactions);
  const settlementSummary = useLedgerStore((s) => s.settlementSummary);
  const pendingSyncReviewCount = useSyncStore((s) => s.pendingReviewCount);
  const openTransaction = useOverlayStore((s) => s.openTransaction);
  const openTransferForAccount = useOverlayStore((s) => s.openTransferForAccount);
  const openReconcileModal = useOverlayStore((s) => s.openReconcileModal);

  return (
    <AssetsTabContent
      active={active}
      createAccountTrigger={createAccountTrigger}
      accounts={accounts}
      categories={categories}
      transactions={transactions}
      settlementSummary={settlementSummary}
      pendingSyncReviewCount={pendingSyncReviewCount}
      openTransaction={openTransaction}
      openTransferForAccount={openTransferForAccount}
      openReconcileModal={openReconcileModal}
    />
  );
};
