import { startTransition, useEffect, useState, useRef, useMemo } from 'react';
import { GearIcon as Settings, PencilSimpleIcon as Pencil } from '@phosphor-icons/react';
import {
  AppShell,
  PageHeader,
  BottomNav,
  SubPageShell,
  SubPageBackButton,
  type NavTab,
} from './components/layout';
import { BalanceSummaryCard } from './components/ledger/BalanceSummaryCard';
import { TransactionGroup } from './components/ledger/TransactionGroup';
import { AddTransactionModal } from './components/ledger/AddTransactionModal';
import {
  StatsView,
  CategoryDetailSubPage,
  type CategoryDrilldownData,
} from './components/stats';
import { BudgetConfigModal } from './components/stats/BudgetConfigModal';
import { NetWorthHeader } from './components/assets/NetWorthHeader';
import { NetWorthTrendCard } from './components/assets/NetWorthTrendCard';
import { AccountList } from './components/assets/AccountList';
import { AccountDetailSubPage } from './components/assets/AccountDetailSubPage';
import { SettingsSubPage } from './components/settings/SettingsSubPage';
import { CategoryManageSubPage } from './components/settings/CategoryManageSubPage';
import { DataManageSubPage } from './components/settings/DataManageSubPage';
import { ImportSubPage } from './components/settings/ImportSubPage';
import { LoanChainModal } from './components/assets/LoanChainModal';
import { ReconcileModal } from './components/assets/ReconcileModal';
import { ReconcileRecordModal } from './components/assets/ReconcileRecordModal';
import { CreateAccountModal } from './components/assets/CreateAccountModal';
import { DeleteAccountModal } from './components/assets/DeleteAccountModal';
import { TransferModal } from './components/assets/TransferModal';
import { Toast } from './components/ui/Toast';
import { ConfirmDialog } from './components/ui/ConfirmDialog';
import { PwaUpdateBanner } from './components/ui/PwaUpdateBanner';
import { PaperButton } from './components/ui/PaperButton';
import { PaperIconButton } from './components/ui/PaperIconButton';
import { PaperDatePickerModal } from './components/ui/PaperDatePickerModal';
import { SegToggle } from './components/ui/SegToggle';
import { toast } from './stores/useToastStore';
import { confirmAction } from './stores/useConfirmStore';
import { useLedgerStore } from './stores/useLedgerStore';
import { useAccountStore } from './stores/useAccountStore';
import { useCategoryStore } from './stores/useCategoryStore';
import { resolveMonthlyBudget, usePreferenceStore } from './stores/usePreferenceStore';
import {
  bootstrapApp,
  reloadAllDomainStores,
  runAutoRepayAndRefresh,
} from './stores/appCoordinator';
import {
  computeMonthSummary,
  filterTransactionsByIncludedAccounts,
  getIncludedNetWorthAccountIds,
} from './domain/finance/balanceCalculator';
import {
  projectTransactionsForMonth,
  projectTransactionsForYear,
} from './domain/finance/amortization';
import {
  computeFutureCashflowOverview,
  isPlannedTransaction,
} from './domain/finance/plannedTransaction';
import {
  computeCategoryDonutStats,
  filterTransactionsByPeriod,
  type PeriodMode,
} from './domain/finance/periodStats';
import type { DeleteAccountOptions } from './domain/account/accountService';
import { isCreditAccount, type Account } from './types/account';
import type { Transaction } from './types/transaction';
import { usePluginUIStore } from './core/plugin/SlotStore';
import { PluginSubPageOutlet } from './plugin-sdk/components/PluginSubPageOutlet';
import { PluginModalOutlet } from './plugin-sdk/components/PluginModalOutlet';
import { syncService } from './domain/sync/syncService';
import { currentYearMonth, stepYearMonth } from './utils/date';
import { isSandboxModeActive, setSandboxMode, resetSandboxData } from './core/db/schema';
import { useTabSwipeGesture } from './hooks/useTabSwipeGesture';

export function App() {
  const [currentTab, setCurrentTab] = useState<NavTab>('ledger');
  const [visitedTabs, setVisitedTabs] = useState<string[]>(['ledger']);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [isCreateAccountOpen, setIsCreateAccountOpen] = useState(false);
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [deletingAccountId, setDeletingAccountId] = useState<string | null>(null);
  const [isLoanHubOpen, setIsLoanHubOpen] = useState(false);
  const [activeDetailAccountId, setActiveDetailAccountId] = useState<string | null>(null);
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isCategoryManageOpen, setIsCategoryManageOpen] = useState(false);
  const [isDataManageOpen, setIsDataManageOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [reconcileAccountId, setReconcileAccountId] = useState<string | null>(null);
  const [inspectingReconcileTxId, setInspectingReconcileTxId] = useState<string | null>(null);
  const [isTransferOpen, setIsTransferOpen] = useState(false);
  const [editingTransferTxId, setEditingTransferTxId] = useState<string | null>(null);
  const [transferDefaultFromId, setTransferDefaultFromId] = useState<string | undefined>(undefined);
  const [transferDefaultToId, setTransferDefaultToId] = useState<string | undefined>(undefined);
  const [freshTxId, setFreshTxId] = useState<string | null>(null);
  const [editingTxId, setEditingTxId] = useState<string | null>(null);
  const [statsMode, setStatsMode] = useState<PeriodMode>('month');
  const [activeCategoryDrilldown, setActiveCategoryDrilldown] = useState<CategoryDrilldownData | null>(null);
  const [budgetModalTarget, setBudgetModalTarget] = useState<{
    month: string;
    expenseCents: number;
    plannedExpenseCents: number;
  } | null>(null);
  const [isLedgerMonthPickerOpen, setIsLedgerMonthPickerOpen] = useState(false);
  const [isLedgerSearching, setIsLedgerSearching] = useState(false);
  const [ledgerMonthDir, setLedgerMonthDir] = useState<'prev' | 'next' | null>(null);
  const [pendingSyncReviewCount, setPendingSyncReviewCount] = useState(
    () => syncService.getPendingReviewCount?.() ?? 0
  );

  useEffect(() => {
    setPendingSyncReviewCount(syncService.getPendingReviewCount?.() ?? 0);
    return syncService.subscribePendingReview?.(() => {
      setPendingSyncReviewCount(syncService.getPendingReviewCount?.() ?? 0);
    });
  }, []);

  useEffect(() => {
    if (!freshTxId) return;
    const timer = window.setTimeout(() => {
      setFreshTxId(null);
    }, 2600);
    return () => window.clearTimeout(timer);
  }, [freshTxId]);

  useEffect(() => {
    if (currentTab !== 'ledger') {
      setFreshTxId(null);
    }
  }, [currentTab]);

  const handleSelectTransaction = (tx: Transaction) => {
    const originalTxId = (tx.ext?.amortize as Record<string, unknown> | undefined)?.originalTxId as string | undefined;
    const lookupId = originalTxId ?? tx.id;
    const targetTx = transactions.find((t) => t.id === lookupId) || tx;

    if (targetTx.type === 'transfer') {
      setEditingTransferTxId(targetTx.id);
      setTransferDefaultFromId(undefined);
      setTransferDefaultToId(undefined);
      setIsTransferOpen(true);
    } else if (targetTx.type === 'reconcile') {
      setInspectingReconcileTxId(targetTx.id);
    } else {
      setEditingTxId(targetTx.id);
      setIsAddOpen(true);
    }
  };

  const mainScrollRef = useRef<HTMLDivElement>(null);

  const {
    currentMonth,
    setCurrentMonth,
    transactions,
    settlementSummary,
    loadTransactions,
    loadSettlementSummary,
  } = useLedgerStore();

  const { accounts, createAccount, updateAccount, deleteAccount, runAutoRepay } =
    useAccountStore();
  const { categories } = useCategoryStore();

  const todayMonth = currentYearMonth();

  const isCurrentNaturalMonth = currentMonth === todayMonth;
  const hasPluginSubPage = Boolean(usePluginUIStore((s) => s.activeSubPage));

  const navigateToMonth = (targetMonth: string) => {
    setFreshTxId(null);
    if (targetMonth !== currentMonth) {
      setLedgerMonthDir(targetMonth > currentMonth ? 'next' : 'prev');
    }
    setCurrentMonth(targetMonth);
  };

  const stepMonth = (offset: number) => {
    navigateToMonth(stepYearMonth(currentMonth, offset));
  };

  const jumpToCurrentMonth = () => {
    navigateToMonth(todayMonth);
  };

  const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const SHORT_MONTH_NAMES = [
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  const [currentYearNum, currentMonthNum] = currentMonth.split('-').map(Number);
  const currentMonthName = MONTH_NAMES[(currentMonthNum || 1) - 1] || `${currentMonthNum}月`;
  const shortMonthName = SHORT_MONTH_NAMES[(currentMonthNum || 1) - 1] || `${currentMonthNum}月`;
  const paperMonthTitle = `${currentMonthName} ${currentYearNum}`;
  const modernMonthTitle = `${shortMonthName}, ${currentYearNum}`;

  useEffect(() => {
    const triggerDailySync = () => {
      void syncService
        .runAutoSyncIfNeeded({
          onStart: () => {
            toast.info('正在进行今日 WebDAV 自动备份...');
          },
        })
        .then((result) => {
          if (!result.ran) return;
          if (result.success) {
            if (result.needsReview) {
              toast.warning(`检测到 ${result.reviewCount || 0} 项云端变更或差异，请在「数据与备份」确认同步`);
              return;
            }
            if (result.changedLocal) {
              void reloadAllDomainStores({
                includeSettings: true,
                syncPlugins: true,
                runAutoRepay: true,
              });
            }
            const attHint =
              result.uploadedAttachments && result.uploadedAttachments > 0
                ? `（含 ${result.uploadedAttachments} 个凭证附件）`
                : '';
            toast.success(`今日数据已自动备份至云端${attHint}`);
          } else {
            toast.warning('今日自动备份失败，请检查网络或 WebDAV 配置');
          }
        });
    };

    void bootstrapApp().then(() => {
      triggerDailySync();
    });

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void runAutoRepayAndRefresh();
        triggerDailySync();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, []);

  const handleCreateNewAccount = () => {
    setIsCreateAccountOpen(true);
  };

  const executeDeleteAccount = async (accountId: string, options: DeleteAccountOptions) => {
    await deleteAccount(accountId, options);
    await loadTransactions();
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

  const currentDetailAccount = useMemo(
    () => (activeDetailAccountId ? accounts.find((a) => a.id === activeDetailAccountId) ?? null : null),
    [activeDetailAccountId, accounts]
  );

  const editingAccount = useMemo(
    () => (editingAccountId ? accounts.find((a) => a.id === editingAccountId) ?? null : null),
    [editingAccountId, accounts]
  );

  const deletingAccount = useMemo(
    () => (deletingAccountId ? accounts.find((a) => a.id === deletingAccountId) ?? null : null),
    [deletingAccountId, accounts]
  );

  const reconcileAccount = useMemo(
    () => (reconcileAccountId ? accounts.find((a) => a.id === reconcileAccountId) ?? null : null),
    [reconcileAccountId, accounts]
  );

  const inspectingReconcileTx = useMemo(
    () => (inspectingReconcileTxId ? transactions.find((t) => t.id === inspectingReconcileTxId) ?? null : null),
    [inspectingReconcileTxId, transactions]
  );

  const inspectingReconcileAccount = useMemo(
    () =>
      inspectingReconcileTx
        ? accounts.find((a) => a.id === inspectingReconcileTx.accountId) ?? null
        : null,
    [inspectingReconcileTx, accounts]
  );

  const editingTx = useMemo(
    () => (editingTxId ? transactions.find((t) => t.id === editingTxId) ?? null : null),
    [editingTxId, transactions]
  );

  const editingTransferTx = useMemo(
    () => (editingTransferTxId ? transactions.find((t) => t.id === editingTransferTxId) ?? null : null),
    [editingTransferTxId, transactions]
  );

  const includedAccountIds = useMemo(
    () => getIncludedNetWorthAccountIds(accounts),
    [accounts]
  );

  const totalAccountsNetWorth = useMemo(() => {
    let total = 0;
    for (const cur of accounts) {
      if (!includedAccountIds.has(cur.id)) continue;
      total += cur.balance;
    }
    return total;
  }, [accounts, includedAccountIds]);

  const loanNetBalance =
    (settlementSummary?.lendPendingAmount || 0) - (settlementSummary?.borrowPendingAmount || 0);
  const totalNetWorth = totalAccountsNetWorth + loanNetBalance;

  const pluginNavTabs = usePluginUIStore((s) => s.navTabs);

  useEffect(() => {
    const isBuiltinTab = ['ledger', 'stats', 'assets'].includes(currentTab);
    const isPluginTab = pluginNavTabs.some((t) => t.id === currentTab);
    if (!isBuiltinTab && !isPluginTab) {
      setCurrentTab('ledger');
    }
  }, [currentTab, pluginNavTabs]);

  const allTabs = useMemo(() => {
    const builtinTabs = [
      { id: 'ledger', order: 10 },
      { id: 'stats', order: 20 },
      { id: 'assets', order: 40 },
    ];
    const mappedPluginTabs = pluginNavTabs.map((pt) => ({
      id: pt.id,
      order: pt.order ?? 30,
    }));
    return [...builtinTabs, ...mappedPluginTabs]
      .sort((a, b) => a.order - b.order)
      .map((t) => t.id);
  }, [pluginNavTabs]);

  const hasPluginModal = usePluginUIStore((s) => Boolean(s.activeModal));

  const isTransactionModalOpen = isAddOpen || Boolean(editingTx);

  const hasActiveSubPage = [
    currentDetailAccount,
    isSettingsOpen,
    isCategoryManageOpen,
    isDataManageOpen,
    isImportOpen,
    activeCategoryDrilldown,
    hasPluginSubPage,
  ].some(Boolean);

  const isSwipeBlocked =
    hasActiveSubPage ||
    [
      isTransactionModalOpen,
      isCreateAccountOpen,
      editingAccount,
      deletingAccount,
      isLoanHubOpen,
      reconcileAccount,
      isTransferOpen,
      editingTransferTx,
      budgetModalTarget,
      isLedgerMonthPickerOpen,
      hasPluginModal,
    ].some(Boolean);

  const switchToTab = (tab: NavTab) => {
    startTransition(() => {
      setLedgerMonthDir(null);
      setVisitedTabs((prev) => (prev.includes(tab) ? prev : [...prev, tab]));
      setCurrentTab(tab);
    });
  };

  useTabSwipeGesture({
    currentTab,
    tabs: allTabs,
    onTabChange: (tab) => switchToTab(tab as NavTab),
    disabled: isSwipeBlocked,
    targetRef: mainScrollRef,
  });

  const activeNavTab = pluginNavTabs.find((t) => t.id === currentTab);

  const displayTransactions = transactions;

  const isAmortizationEnabled = usePreferenceStore((s) => s.isAmortizationEnabled);
  const isBudgetEnabled = usePreferenceStore((s) => s.isBudgetEnabled);
  const monthlyBudgetCents = usePreferenceStore((s) => s.monthlyBudgetCents);
  const monthlyBudgetOverrides = usePreferenceStore((s) => s.monthlyBudgetOverrides);
  const saveBudgetConfig = usePreferenceStore((s) => s.saveBudgetConfig);
  const ledgerMonthlyBudgetCents = isBudgetEnabled
    ? resolveMonthlyBudget(monthlyBudgetCents, monthlyBudgetOverrides, currentMonth)
    : null;

  const currentMonthTransactions = useMemo(() => {
    if (isAmortizationEnabled) {
      return projectTransactionsForMonth(displayTransactions, currentMonth);
    }
    return displayTransactions.filter((t) => typeof t.date === 'string' && t.date.startsWith(currentMonth));
  }, [displayTransactions, currentMonth, isAmortizationEnabled]);

  const displayMonthSummary = useMemo(() => {
    return computeMonthSummary(currentMonthTransactions, displayTransactions, {
      includedAccountIds,
      currentMonth,
      isAmortizationEnabled,
    });
  }, [currentMonthTransactions, displayTransactions, includedAccountIds, currentMonth, isAmortizationEnabled]);

  const cashflowOverview = useMemo(() => {
    return computeFutureCashflowOverview({
      accounts,
      transactions: displayTransactions,
      currentMonth,
    });
  }, [accounts, displayTransactions, currentMonth]);

  const liveCategoryDrilldown = useMemo<CategoryDrilldownData | null>(() => {
    if (!activeCategoryDrilldown) return null;
    if (!activeCategoryDrilldown.periodStart || !activeCategoryDrilldown.periodEnd) {
      return activeCategoryDrilldown;
    }

    const activeTxType: 'expense' | 'income' =
      activeCategoryDrilldown.txType ??
      (activeCategoryDrilldown.category.type === 'income' ? 'income' : 'expense');
    const drillMode = activeCategoryDrilldown.mode ?? statsMode;
    const drillPeriodKey = activeCategoryDrilldown.periodKey ?? activeCategoryDrilldown.periodStart.slice(0, 7);
    const scopedIncludedIds = accounts.length > 0 ? includedAccountIds : undefined;
    const scopedAll = filterTransactionsByIncludedAccounts(displayTransactions, scopedIncludedIds).filter(
      (t) => !isPlannedTransaction(t)
    );
    let periodTxs: Transaction[];
    if (drillMode === 'month' && isAmortizationEnabled) {
      periodTxs = projectTransactionsForMonth(scopedAll, drillPeriodKey);
    } else if (drillMode === 'year' && isAmortizationEnabled) {
      periodTxs = projectTransactionsForYear(scopedAll, drillPeriodKey);
    } else {
      periodTxs = filterTransactionsByPeriod(
        scopedAll,
        activeCategoryDrilldown.periodStart,
        activeCategoryDrilldown.periodEnd
      );
    }

    const categoryId = activeCategoryDrilldown.category.id;
    const latestCat = categories.find((c) => c.id === categoryId) ?? activeCategoryDrilldown.category;
    const statsRes = computeCategoryDonutStats(
      periodTxs,
      categories,
      displayTransactions,
      isAmortizationEnabled,
      drillPeriodKey,
      drillMode,
      activeTxType,
      scopedIncludedIds
    );
    const statItem = statsRes.items.find((d) => d.categoryId === categoryId);
    const catTxs = periodTxs.filter(
      (tx) =>
        tx.categoryId === categoryId &&
        tx.type === activeTxType &&
        (activeTxType === 'expense' || !tx.offsetTransactionId)
    );

    return {
      ...activeCategoryDrilldown,
      category: latestCat,
      transactions: catTxs,
      totalExpense: statItem ? statItem.amount : 0,
      categoryPercentage: statItem ? statItem.percentage : 0,
      previousAmount: statItem?.previousAmount,
      momRate: statItem?.momRate,
      isNew: statItem?.isNew,
    };
  }, [
    activeCategoryDrilldown,
    accounts.length,
    includedAccountIds,
    displayTransactions,
    categories,
    isAmortizationEnabled,
    statsMode,
  ]);

  const scrollActiveTabToTop = (behavior: ScrollBehavior = 'smooth') => {
    const activePanel = mainScrollRef.current?.querySelector<HTMLElement>(
      '[data-tab-panel-active="true"]'
    );
    const scrollTarget = activePanel?.classList.contains('main-scroll-content')
      ? activePanel
      : activePanel?.querySelector<HTMLElement>('.main-scroll-content');
    scrollTarget?.scrollTo({ top: 0, behavior });
  };

  const handleScrollToTop = () => {
    scrollActiveTabToTop('smooth');
  };

  const renderHeader = () => {
    if (currentTab === 'ledger') {
      return (
        <PageHeader
          title={paperMonthTitle}
          modernTitle={modernMonthTitle}
          titleTransitionKey={currentMonth}
          titleTransitionDirection={ledgerMonthDir}
          onTitleClick={() => setIsLedgerMonthPickerOpen(true)}
          titleActionLabel="选择月份"
          showMonthStep={true}
          onPrevMonth={() => stepMonth(-1)}
          onNextMonth={() => stepMonth(1)}
          showBackToToday={!isCurrentNaturalMonth}
          onBackToToday={jumpToCurrentMonth}
          onDoubleClick={handleScrollToTop}
        />
      );
    }

    if (currentTab === 'stats') {
      return (
        <PageHeader
          title="Statistics"
          modernTitle="统计"
          onDoubleClick={handleScrollToTop}
          rightAction={
            <SegToggle
              options={[
                { value: 'week', label: '周' },
                { value: 'month', label: '月' },
                { value: 'year', label: '年' },
                { value: 'custom', label: '自定义' },
              ]}
              value={statsMode}
              onChange={(val) => setStatsMode(val as PeriodMode)}
              size="sm"
              fullWidth={false}
            />
          }
        />
      );
    }

    if (activeNavTab) {
      return (
        <PageHeader
          title={activeNavTab.headerTitle || activeNavTab.label}
          modernTitle={activeNavTab.modernHeaderTitle || activeNavTab.label}
          onDoubleClick={handleScrollToTop}
        />
      );
    }

    return (
      <PageHeader
        title="Assets"
        modernTitle="资产"
        onDoubleClick={handleScrollToTop}
        rightAction={
          <div className="relative">
            <PaperIconButton
              icon={Settings}
              size="md"
              variant="surface"
              onClick={() => setIsSettingsOpen(true)}
              title={
                pendingSyncReviewCount > 0
                  ? `设置（${pendingSyncReviewCount} 项同步变更待确认）`
                  : '设置'
              }
              aria-label={
                pendingSyncReviewCount > 0
                  ? `设置（${pendingSyncReviewCount} 项同步变更待确认）`
                  : '设置'
              }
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
    );
  };

  return (
    <AppShell>
      {isSandboxModeActive() && (
        <div className="flex w-full items-center justify-between border-b border-(--color-accent)/30 bg-(--color-accent)/10 px-3.5 py-1.5 font-mono text-xs text-(--ink-primary) select-none">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="size-2 shrink-0 animate-pulse rounded-full bg-(--color-accent)" />
            <span className="truncate font-medium">测试沙盒 (与真实数据隔离)</span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <PaperButton
              variant="secondary"
              size="xs"
              onClick={() => void resetSandboxData()}
            >
              重置
            </PaperButton>
            <PaperButton
              variant="primary"
              size="xs"
              onClick={() => setSandboxMode(false)}
            >
              退出测试
            </PaperButton>
          </div>
        </div>
      )}
      <div key={currentTab} className="tab-header-enter w-full">
        {renderHeader()}
      </div>

      <main
        ref={mainScrollRef}
        className="flex min-h-0 w-full flex-1 flex-col overflow-hidden p-0"
      >
        {visitedTabs.includes('ledger') && (
          <div
            data-tab-panel-active={currentTab === 'ledger' ? 'true' : 'false'}
            className={
              currentTab === 'ledger'
                ? 'main-scroll-content min-h-0 w-full flex-1 overflow-x-hidden overflow-y-auto overscroll-contain p-0'
                : 'hidden'
            }
          >
            <div className="tab-page-enter w-full">
              {!isLedgerSearching && (
                <div className="tab-stagger-1 w-full">
                  <BalanceSummaryCard
                    summary={displayMonthSummary}
                    monthStr={currentMonth}
                    periodDirection={ledgerMonthDir}
                    isBudgetEnabled={isBudgetEnabled}
                    monthlyBudgetCents={ledgerMonthlyBudgetCents}
                    cashflowOverview={cashflowOverview}
                    isCurrentOrFutureMonth={currentMonth >= todayMonth}
                    onJumpToMonth={navigateToMonth}
                    onEditBudget={() =>
                      setBudgetModalTarget({
                        month: currentMonth,
                        expenseCents: displayMonthSummary.totalExpense,
                        plannedExpenseCents: displayMonthSummary.plannedExpense ?? 0,
                      })
                    }
                  />
                </div>
              )}

              <div className="tab-stagger-2 w-full">
                <TransactionGroup
                  transactions={currentMonthTransactions}
                  searchTransactions={displayTransactions}
                  categories={categories}
                  accounts={accounts}
                  pageSize={15}
                  freshTxId={freshTxId}
                  onClearFreshTx={() => setFreshTxId(null)}
                  onSelectTransaction={handleSelectTransaction}
                  onSearchStateChange={setIsLedgerSearching}
                  periodKey={currentMonth}
                  periodDirection={ledgerMonthDir}
                />
              </div>
            </div>
          </div>
        )}

        {visitedTabs.includes('stats') && (
          <div
            data-tab-panel-active={currentTab === 'stats' ? 'true' : 'false'}
            className={
              currentTab === 'stats'
                ? 'flex min-h-0 w-full flex-1 flex-col overflow-hidden p-0'
                : 'hidden'
            }
          >
            <StatsView
              allTransactions={displayTransactions}
              categories={categories}
              accounts={accounts}
              mode={statsMode}
              onModeChange={setStatsMode}
              onOpenCategoryDrilldown={setActiveCategoryDrilldown}
              onSelectTransaction={handleSelectTransaction}
              onEditBudget={(month, expenseCents, plannedExpenseCents) =>
                setBudgetModalTarget({ month, expenseCents, plannedExpenseCents })
              }
            />
          </div>
        )}

        {visitedTabs.includes('assets') && (
          <div
            data-tab-panel-active={currentTab === 'assets' ? 'true' : 'false'}
            className={
              currentTab === 'assets'
                ? 'main-scroll-content min-h-0 w-full flex-1 overflow-x-hidden overflow-y-auto overscroll-contain p-0'
                : 'hidden'
            }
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
                      transactions={displayTransactions}
                      targetEndMonth={todayMonth}
                    />
                  </div>
                )}

                <div className="tab-stagger-3 w-full">
                  <AccountList
                    accounts={accounts}
                    onSelectAccount={(acct) => setActiveDetailAccountId(acct.id)}
                    onDeleteAccount={handleRequestDeleteAccount}
                    onAddAccount={handleCreateNewAccount}
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {activeNavTab && (
          <div
            data-tab-panel-active="true"
            className="main-scroll-content min-h-0 w-full flex-1 overflow-x-hidden overflow-y-auto overscroll-contain p-0"
          >
            <div className="tab-page-enter w-full">
              <activeNavTab.component />
            </div>
          </div>
        )}
      </main>

      <SubPageShell
        isOpen={Boolean(currentDetailAccount)}
        onClose={() => setActiveDetailAccountId(null)}
        header={
          <PageHeader
            title={currentDetailAccount?.name || ''}
            centerTitle={true}
            leftAction={<SubPageBackButton label="资产" />}
            rightAction={
              currentDetailAccount ? (
                <PaperButton
                  variant="secondary"
                  size="compact"
                  leftIcon={<Pencil className="size-3.5" />}
                  onClick={() => setEditingAccountId(currentDetailAccount.id)}
                  title="编辑账户"
                >
                  编辑
                </PaperButton>
              ) : undefined
            }
          />
        }
      >
        {currentDetailAccount && (
          <AccountDetailSubPage
            account={currentDetailAccount}
            transactions={displayTransactions}
            categories={categories}
            accounts={accounts}
            onEditAccount={() => setEditingAccountId(currentDetailAccount.id)}
            onOpenReconcile={() => setReconcileAccountId(currentDetailAccount.id)}
            onOpenTransfer={(acct) => {
              setEditingTransferTxId(null);
              if (isCreditAccount(acct)) {
                setTransferDefaultFromId(
                  acct.repaymentAccountId ||
                    accounts.find((a) => !a.isArchived && a.id !== acct.id)?.id
                );
                setTransferDefaultToId(acct.id);
              } else {
                setTransferDefaultFromId(acct.id);
                setTransferDefaultToId(undefined);
              }
              setIsTransferOpen(true);
            }}
            onToggleIncludeInNetWorth={async (acct, nextValue) => {
              await updateAccount(acct.id, { includeInNetWorth: nextValue });
              await loadSettlementSummary();
            }}
            onToggleAutoRepay={async (acct, nextValue) => {
              await updateAccount(acct.id, { autoRepay: nextValue });
              if (nextValue) {
                const created = await runAutoRepay();
                if (created > 0) {
                  await Promise.all([loadTransactions(), loadSettlementSummary()]);
                }
              }
            }}
            onDeleteAccount={handleRequestDeleteAccount}
            onSelectTransaction={handleSelectTransaction}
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
        <SettingsSubPage
          onClose={() => setIsSettingsOpen(false)}
          onOpenImport={() => setIsImportOpen(true)}
          onOpenCategories={() => setIsCategoryManageOpen(true)}
          onOpenDataManage={() => setIsDataManageOpen(true)}
        />
      </SubPageShell>

      <SubPageShell
        isOpen={isCategoryManageOpen}
        onClose={() => setIsCategoryManageOpen(false)}
        className="z-50"
        header={
          <PageHeader
            title="分类管理"
            centerTitle={true}
            leftAction={<SubPageBackButton label="设置" />}
          />
        }
      >
        <CategoryManageSubPage />
      </SubPageShell>

      <SubPageShell
        isOpen={isDataManageOpen}
        onClose={() => setIsDataManageOpen(false)}
        className="z-50"
        header={
          <PageHeader
            title="数据与备份"
            centerTitle={true}
            leftAction={<SubPageBackButton label="设置" />}
          />
        }
      >
        <DataManageSubPage
          onOpenImport={() => setIsImportOpen(true)}
        />
      </SubPageShell>

      <SubPageShell
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        className="z-50"
        header={
          <PageHeader
            title="账本导入"
            centerTitle={true}
            leftAction={<SubPageBackButton label="返回" />}
          />
        }
      >
        <ImportSubPage
          onClose={() => setIsImportOpen(false)}
          onImportSuccess={() => {
            void reloadAllDomainStores({ includeSettings: false });
          }}
        />
      </SubPageShell>

      <SubPageShell
        isOpen={Boolean(liveCategoryDrilldown)}
        onClose={() => setActiveCategoryDrilldown(null)}
        header={
          <PageHeader
            title={liveCategoryDrilldown?.category.name || '分类明细'}
            centerTitle={true}
            leftAction={<SubPageBackButton label="统计" />}
          />
        }
      >
        {liveCategoryDrilldown && (
          <CategoryDetailSubPage
            data={liveCategoryDrilldown}
            categories={categories}
            accounts={accounts}
            onSelectTransaction={handleSelectTransaction}
          />
        )}
      </SubPageShell>

      <BottomNav
        hidden={hasActiveSubPage}
        currentTab={currentTab}
        showAddButton={
          currentTab === 'ledger' ||
          currentTab === 'assets' ||
          Boolean(activeNavTab?.addAction)
        }
        addButtonTitle={activeNavTab?.addAction?.title}
        isAddOpen={isTransactionModalOpen}
        onTabChange={(tab) => {
          if (tab === currentTab) {
            scrollActiveTabToTop('smooth');
          } else {
            switchToTab(tab);
          }
        }}
        onAddClick={() => {
          if (currentTab === 'ledger') {
            setEditingTxId(null);
            setIsAddOpen((prev) => !prev);
          } else if (activeNavTab?.addAction) {
            usePluginUIStore.getState().openModal(activeNavTab.addAction.modalId);
          } else if (currentTab === 'assets') {
            handleCreateNewAccount();
          }
        }}
      />

      <AddTransactionModal
        isOpen={isTransactionModalOpen}
        editingTransaction={editingTx}
        onClose={() => {
          setIsAddOpen(false);
          setEditingTxId(null);
        }}
        onSuccess={(newId, txDate) => {
          setFreshTxId(newId);
          if (!editingTx) {
            const txMonth = txDate?.slice(0, 7);
            if (txMonth && txMonth !== currentMonth) {
              navigateToMonth(txMonth);
            }
            scrollActiveTabToTop('smooth');
          }
        }}
      />

      <LoanChainModal
        isOpen={isLoanHubOpen}
        onClose={() => setIsLoanHubOpen(false)}
        onSelectTransaction={handleSelectTransaction}
      />

      <BudgetConfigModal
        isOpen={Boolean(budgetModalTarget)}
        onClose={() => setBudgetModalTarget(null)}
        targetMonth={budgetModalTarget?.month ?? currentMonth}
        monthlyBudgetCents={monthlyBudgetCents}
        monthlyBudgetOverrides={monthlyBudgetOverrides}
        currentExpenseCents={budgetModalTarget?.expenseCents ?? displayMonthSummary.totalExpense}
        plannedExpenseCents={
          budgetModalTarget?.plannedExpenseCents ?? (displayMonthSummary.plannedExpense ?? 0)
        }
        onSave={saveBudgetConfig}
      />

      <PaperDatePickerModal
        isOpen={isLedgerMonthPickerOpen}
        onClose={() => setIsLedgerMonthPickerOpen(false)}
        mode="month"
        value={currentMonth}
        onChange={(ym) => {
          if (ym) {
            navigateToMonth(ym);
          }
        }}
      />

      <ReconcileModal
        account={reconcileAccount}
        isOpen={Boolean(reconcileAccount)}
        onClose={() => setReconcileAccountId(null)}
      />

      <ReconcileRecordModal
        transaction={inspectingReconcileTx}
        account={inspectingReconcileAccount}
        isOpen={Boolean(inspectingReconcileTx)}
        onClose={() => setInspectingReconcileTxId(null)}
        onDelete={async (txId) => {
          await useLedgerStore.getState().deleteTransaction(txId);
        }}
        onReconcileAgain={(acct) => {
          setReconcileAccountId(acct.id);
        }}
      />

      <TransferModal
        isOpen={isTransferOpen}
        editingTransaction={editingTransferTx}
        defaultFromAccountId={transferDefaultFromId}
        defaultToAccountId={transferDefaultToId}
        accounts={accounts}
        onClose={() => {
          setIsTransferOpen(false);
          setEditingTransferTxId(null);
          setTransferDefaultFromId(undefined);
          setTransferDefaultToId(undefined);
        }}
        onConfirm={async (input) => {
          if (editingTransferTx) {
            await useLedgerStore.getState().updateTransaction(editingTransferTx.id, {
              type: 'transfer',
              amount: input.amountCents,
              accountId: input.fromAccountId,
              toAccountId: input.toAccountId,
              date: input.date,
              note: input.note,
              categoryId: 'cat_transfer',
            });
          } else {
            await useLedgerStore.getState().recordTransaction({
              type: 'transfer',
              amount: input.amountCents,
              accountId: input.fromAccountId,
              toAccountId: input.toAccountId,
              date: input.date,
              note: input.note,
              categoryId: 'cat_transfer',
            });
          }
        }}
        onDelete={async (id) => {
          await useLedgerStore.getState().deleteTransaction(id);
        }}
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
          await createAccount(input);
          const created = input.autoRepay ? await runAutoRepay() : 0;
          if ((input.initialBalance && input.initialBalance !== 0) || created > 0) {
            await loadTransactions();
            await loadSettlementSummary();
          }
        }}
        onUpdate={async (id, patch) => {
          await updateAccount(id, patch);
          if (patch.autoRepay) {
            const created = await runAutoRepay();
            if (created > 0) {
              await loadTransactions();
            }
          }
          await loadSettlementSummary();
        }}
      />

      <DeleteAccountModal
        isOpen={Boolean(deletingAccount)}
        account={deletingAccount}
        accounts={accounts}
        transactions={displayTransactions}
        onClose={() => setDeletingAccountId(null)}
        onConfirm={async (options) => {
          if (!deletingAccount) return;
          await executeDeleteAccount(deletingAccount.id, options);
        }}
      />

      <PluginSubPageOutlet />
      <PluginModalOutlet />
      <PwaUpdateBanner />
      <Toast />
      <ConfirmDialog />
    </AppShell>
  );
}

export default App;
