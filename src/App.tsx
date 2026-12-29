import React, { Suspense, lazy, startTransition, useEffect, useState, useRef, useMemo } from 'react';
import { AppShell, PageHeader, BottomNav, type NavTab } from './components/layout';
import { LedgerTabView } from './components/ledger/LedgerTabView';
import { TransactionModalHost } from './components/ledger/TransactionModalHost';
import { Toast } from './components/ui/Toast';
import { ConfirmDialog } from './components/ui/ConfirmDialog';
import { PwaUpdateBanner } from './components/ui/PwaUpdateBanner';
import { PaperButton } from './components/ui/PaperButton';
import { toast } from './stores/useToastStore';
import { useLedgerStore } from './stores/useLedgerStore';
import { useAccountStore } from './stores/useAccountStore';
import { useCategoryStore } from './stores/useCategoryStore';
import { useOverlayStore } from './stores/useOverlayStore';
import { useSyncStore } from './stores/useSyncStore';
import {
  bootstrapApp,
  reloadAllDomainStores,
  runAutoRepayAndRefresh,
} from './stores/appCoordinator';
import { usePluginUIStore } from './core/plugin/SlotStore';
import { PluginSubPageOutlet } from './plugin-sdk/components/PluginSubPageOutlet';
import { PluginModalOutlet } from './plugin-sdk/components/PluginModalOutlet';
import { isSandboxModeActive, setSandboxMode, resetSandboxData } from './core/db/schema';
import { useTabSwipeGesture } from './hooks/useTabSwipeGesture';
import type { Transaction } from './types/transaction';
import type { Category } from './types/category';
import type { Account } from './types/account';

const StatsView = lazy(() =>
  import('./components/stats/StatsView').then((m) => ({ default: m.StatsView }))
);
const AssetsTabView = lazy(() =>
  import('./components/assets/AssetsTabView').then((m) => ({ default: m.AssetsTabView }))
);

interface StatsTabPanelProps {
  active: boolean;
  transactions: Transaction[];
  categories: Category[];
  accounts: Account[];
}

const StatsTabPanel = React.memo<StatsTabPanelProps>(
  ({ active, transactions, categories, accounts }) => (
    <div
      data-tab-panel-active={active ? 'true' : 'false'}
      className={
        active
          ? 'flex min-h-0 w-full flex-1 flex-col overflow-hidden p-0'
          : 'hidden'
      }
    >
      <Suspense fallback={null}>
        <StatsView
          allTransactions={transactions}
          categories={categories}
          accounts={accounts}
          showPageHeader
        />
      </Suspense>
    </div>
  ),
  (prev, next) => !prev.active && !next.active
);

const StatsTabHost: React.FC<{ active: boolean }> = ({ active }) => {
  const transactions = useLedgerStore((s) => s.transactions);
  const categories = useCategoryStore((s) => s.categories);
  const accounts = useAccountStore((s) => s.accounts);
  return (
    <StatsTabPanel
      active={active}
      transactions={transactions}
      categories={categories}
      accounts={accounts}
    />
  );
};

export function App() {
  const [currentTab, setCurrentTab] = useState<NavTab>('ledger');
  const [visitedTabs, setVisitedTabs] = useState<string[]>(['ledger']);
  const [createAccountTrigger, setCreateAccountTrigger] = useState(0);
  const mainScrollRef = useRef<HTMLDivElement>(null);

  const currentMonth = useLedgerStore((s) => s.currentMonth);
  const setCurrentMonth = useLedgerStore((s) => s.setCurrentMonth);
  const openSubPageCount = useOverlayStore((s) => s.openSubPageCount);
  const openModalCount = useOverlayStore((s) => s.openModalCount);
  const isAddTxOpen = useOverlayStore((s) => s.isAddTxOpen);
  const editingTxId = useOverlayStore((s) => s.editingTxId);
  const freshTxId = useOverlayStore((s) => s.freshTxId);
  const setFreshTxId = useOverlayStore((s) => s.setFreshTxId);
  const toggleAddTransaction = useOverlayStore((s) => s.toggleAddTransaction);

  const pluginNavTabs = usePluginUIStore((s) => s.navTabs);
  const hasPluginSubPage = usePluginUIStore((s) => Boolean(s.activeSubPage));
  const hasPluginModal = usePluginUIStore((s) => Boolean(s.activeModal));

  useEffect(() => {
    if (!freshTxId) return;
    const timer = window.setTimeout(() => setFreshTxId(null), 2600);
    return () => window.clearTimeout(timer);
  }, [freshTxId, setFreshTxId]);

  useEffect(() => {
    if (currentTab !== 'ledger') setFreshTxId(null);
  }, [currentTab, setFreshTxId]);

  useEffect(() => {
    const triggerDailySync = () => {
      void useSyncStore
        .getState()
        .runAutoSyncIfNeeded({
          onStart: () => {
            toast.info('正在进行今日 WebDAV 自动备份...');
          },
        })
        .then((result) => {
          if (!result.ran) return;
          if (result.success) {
            if (result.needsReview) {
              toast.warning(
                `检测到 ${result.reviewCount || 0} 项云端变更或差异，请在「数据与备份」确认同步`
              );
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

  const hasActiveSubPage = openSubPageCount > 0 || hasPluginSubPage;
  const isSwipeBlocked = hasActiveSubPage || openModalCount > 0 || hasPluginModal;
  const isTransactionModalOpen = isAddTxOpen || Boolean(editingTxId);

  const switchToTab = (tab: NavTab) => {
    startTransition(() => {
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

  const scrollActiveTabToTop = (behavior: ScrollBehavior = 'smooth') => {
    const activePanel = mainScrollRef.current?.querySelector<HTMLElement>(
      '[data-tab-panel-active="true"]'
    );
    const scrollTarget = activePanel?.classList.contains('main-scroll-content')
      ? activePanel
      : activePanel?.querySelector<HTMLElement>('.main-scroll-content');
    scrollTarget?.scrollTo({ top: 0, behavior });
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
            <PaperButton variant="secondary" size="xs" onClick={() => void resetSandboxData()}>
              重置
            </PaperButton>
            <PaperButton variant="primary" size="xs" onClick={() => setSandboxMode(false)}>
              退出测试
            </PaperButton>
          </div>
        </div>
      )}

      <main
        ref={mainScrollRef}
        className="flex min-h-0 w-full flex-1 flex-col overflow-hidden p-0"
      >
        {visitedTabs.includes('ledger') && <LedgerTabView active={currentTab === 'ledger'} />}

        {visitedTabs.includes('stats') && <StatsTabHost active={currentTab === 'stats'} />}

        {visitedTabs.includes('assets') && (
          <Suspense fallback={null}>
            <AssetsTabView
              active={currentTab === 'assets'}
              createAccountTrigger={createAccountTrigger}
            />
          </Suspense>
        )}

        {activeNavTab && (
          <div
            data-tab-panel-active="true"
            className="flex min-h-0 w-full flex-1 flex-col overflow-hidden p-0"
          >
            <div className="tab-header-enter w-full">
              <PageHeader
                title={activeNavTab.headerTitle || activeNavTab.label}
                modernTitle={activeNavTab.modernHeaderTitle || activeNavTab.label}
                onDoubleClick={() => scrollActiveTabToTop('smooth')}
              />
            </div>
            <div className="main-scroll-content min-h-0 w-full flex-1 overflow-x-hidden overflow-y-auto overscroll-contain p-0">
              <div className="tab-page-enter w-full">
                <activeNavTab.component />
              </div>
            </div>
          </div>
        )}
      </main>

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
            toggleAddTransaction();
          } else if (activeNavTab?.addAction) {
            usePluginUIStore.getState().openModal(activeNavTab.addAction.modalId);
          } else if (currentTab === 'assets') {
            setCreateAccountTrigger((n) => n + 1);
          }
        }}
      />

      <TransactionModalHost
        onTransactionCreated={(_txId, txDate) => {
          const txMonth = txDate?.slice(0, 7);
          if (txMonth && txMonth !== currentMonth) {
            setCurrentMonth(txMonth);
          }
          scrollActiveTabToTop('smooth');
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
