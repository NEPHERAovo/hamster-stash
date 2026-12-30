import React, { Suspense, lazy, startTransition, useCallback, useEffect, useState, useRef, useMemo } from 'react';
import { AppShell, PageHeader, BottomNav, type NavTab } from './components/layout';
import { buildOrderedNavTabs } from './components/layout/bottomNavHelpers';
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
  (prev, next) => {
    if (!prev.active && !next.active) return true;
    return (
      prev.active === next.active &&
      prev.transactions === next.transactions &&
      prev.categories === next.categories &&
      prev.accounts === next.accounts
    );
  }
);

const TabSwipeGate: React.FC<{
  currentTab: NavTab;
  tabs: string[];
  onTabChange: (tab: NavTab) => void;
  targetRef: React.RefObject<HTMLDivElement | null>;
}> = ({ currentTab, tabs, onTabChange, targetRef }) => {
  const isSwipeBlocked = useOverlayStore((s) => s.openSubPageCount > 0 || s.openModalCount > 0);
  const hasPluginOverlay = usePluginUIStore((s) => Boolean(s.activeSubPage || s.activeModal));

  useTabSwipeGesture({
    currentTab,
    tabs,
    onTabChange: (tab) => onTabChange(tab as NavTab),
    disabled: isSwipeBlocked || hasPluginOverlay,
    targetRef,
  });

  return null;
};

interface AppBottomNavHostProps {
  currentTab: NavTab;
  showAddButton: boolean;
  addButtonTitle?: string;
  onTabChange: (tab: NavTab) => void;
  onAddClick: () => void;
}

const AppBottomNavHost: React.FC<AppBottomNavHostProps> = ({
  currentTab,
  showAddButton,
  addButtonTitle,
  onTabChange,
  onAddClick,
}) => {
  const hasOpenSubPage = useOverlayStore((s) => s.openSubPageCount > 0);
  const isTransactionModalOpen = useOverlayStore((s) => s.isAddTxOpen || Boolean(s.editingTxId));
  const hasPluginSubPage = usePluginUIStore((s) => Boolean(s.activeSubPage));

  return (
    <BottomNav
      hidden={hasOpenSubPage || hasPluginSubPage}
      currentTab={currentTab}
      showAddButton={showAddButton}
      addButtonTitle={addButtonTitle}
      isAddOpen={isTransactionModalOpen}
      onTabChange={onTabChange}
      onAddClick={onAddClick}
    />
  );
};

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

  const pluginNavTabs = usePluginUIStore((s) => s.navTabs);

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

    let prefetchTimer: number | null = null;
    void bootstrapApp().then(() => {
      triggerDailySync();
      prefetchTimer = window.setTimeout(() => {
        void import('./components/stats/StatsView');
        void import('./components/assets/AssetsTabView');
      }, 1200);
    });

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void runAutoRepayAndRefresh();
        triggerDailySync();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      if (prefetchTimer !== null) {
        window.clearTimeout(prefetchTimer);
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    const isBuiltinTab = ['ledger', 'stats', 'assets'].includes(currentTab);
    const isPluginTab = pluginNavTabs.some((t) => t.id === currentTab);
    if (!isBuiltinTab && !isPluginTab) {
      setCurrentTab('ledger');
    }
  }, [currentTab, pluginNavTabs]);

  const allTabs = useMemo(
    () => buildOrderedNavTabs(pluginNavTabs).map((t) => t.id),
    [pluginNavTabs]
  );

  const switchToTab = useCallback((tab: NavTab) => {
    if (tab !== 'ledger') {
      useOverlayStore.getState().setFreshTxId(null);
    }
    startTransition(() => {
      setVisitedTabs((prev) => (prev.includes(tab) ? prev : [...prev, tab]));
      setCurrentTab(tab);
    });
  }, []);

  const activeNavTab = pluginNavTabs.find((t) => t.id === currentTab);

  const scrollActiveTabToTop = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const activePanel = mainScrollRef.current?.querySelector<HTMLElement>(
      '[data-tab-panel-active="true"]'
    );
    const scrollTarget = activePanel?.classList.contains('main-scroll-content')
      ? activePanel
      : activePanel?.querySelector<HTMLElement>('.main-scroll-content');
    scrollTarget?.scrollTo({ top: 0, behavior });
  }, []);

  const handleTransactionCreated = useCallback(
    (_txId: string, txDate?: string) => {
      const txMonth = txDate?.slice(0, 7);
      const ledgerState = useLedgerStore.getState();
      if (txMonth && txMonth !== ledgerState.currentMonth) {
        ledgerState.setCurrentMonth(txMonth);
      }
      scrollActiveTabToTop('smooth');
    },
    [scrollActiveTabToTop]
  );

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

      <TabSwipeGate
        currentTab={currentTab}
        tabs={allTabs}
        onTabChange={switchToTab}
        targetRef={mainScrollRef}
      />

      <AppBottomNavHost
        currentTab={currentTab}
        showAddButton={
          currentTab === 'ledger' ||
          currentTab === 'assets' ||
          Boolean(activeNavTab?.addAction)
        }
        addButtonTitle={activeNavTab?.addAction?.title}
        onTabChange={(tab) => {
          if (tab === currentTab) {
            scrollActiveTabToTop('smooth');
          } else {
            switchToTab(tab);
          }
        }}
        onAddClick={() => {
          if (currentTab === 'ledger') {
            useOverlayStore.getState().toggleAddTransaction();
          } else if (activeNavTab?.addAction) {
            usePluginUIStore.getState().openModal(activeNavTab.addAction.modalId);
          } else if (currentTab === 'assets') {
            setCreateAccountTrigger((n) => n + 1);
          }
        }}
      />

      <TransactionModalHost onTransactionCreated={handleTransactionCreated} />

      <PluginSubPageOutlet />
      <PluginModalOutlet />
      <PwaUpdateBanner />
      <Toast />
      <ConfirmDialog />
    </AppShell>
  );
}

export default App;
