import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PageHeader } from '../layout';
import { BalanceSummaryCard } from './BalanceSummaryCard';
import { TransactionGroup } from './TransactionGroup';
import { PaperDatePickerModal } from '../ui/PaperDatePickerModal';
import {
  computeMonthSummary,
  getIncludedNetWorthAccountIds,
} from '../../domain/finance/balanceCalculator';
import { projectTransactionsForMonth } from '../../domain/finance/amortization';
import { computeFutureCashflowOverview } from '../../domain/finance/plannedTransaction';
import { useAccountStore } from '../../stores/useAccountStore';
import { useCategoryStore } from '../../stores/useCategoryStore';
import { useLedgerStore } from '../../stores/useLedgerStore';
import { useOverlayStore } from '../../stores/useOverlayStore';
import { resolveMonthlyBudget, usePreferenceStore } from '../../stores/usePreferenceStore';
import { currentYearMonth, formatMonthDisplayTitle, stepYearMonth } from '../../utils/date';
import { isPerfEnabled, markPerf } from '../../utils/perfMonitor';
import type { Transaction } from '../../types/transaction';
import type { Account } from '../../types/account';
import type { Category } from '../../types/category';

export interface LedgerTabViewProps {
  active: boolean;
}

interface LedgerTabContentProps {
  active: boolean;
  currentMonth: string;
  setCurrentMonth: (month: string) => void;
  transactions: Transaction[];
  accounts: Account[];
  categories: Category[];
  freshTxId: string | null;
  setFreshTxId: (id: string | null) => void;
  openTransaction: (tx: Transaction, allTransactions: Transaction[]) => void;
  openBudgetModal: (target: { month: string; expenseCents: number; plannedExpenseCents: number }) => void;
  isAmortizationEnabled: boolean;
  isBudgetEnabled: boolean;
  monthlyBudgetCents: number | null;
  monthlyBudgetOverrides: Record<string, number>;
}

const LedgerTabContent = React.memo<LedgerTabContentProps>(
  ({
    active,
    currentMonth,
    setCurrentMonth,
    transactions,
    accounts,
    categories,
    freshTxId,
    setFreshTxId,
    openTransaction,
    openBudgetModal,
    isAmortizationEnabled,
    isBudgetEnabled,
    monthlyBudgetCents,
    monthlyBudgetOverrides,
  }) => {
    const scrollRef = useRef<HTMLDivElement>(null);
    const [isSearching, setIsSearching] = useState(false);
    const [isMonthPickerOpen, setIsMonthPickerOpen] = useState(false);
    const [monthDir, setMonthDir] = useState<'prev' | 'next' | null>(null);

    const todayMonth = currentYearMonth();
    const { paperTitle: paperMonthTitle, modernTitle: modernMonthTitle } =
      formatMonthDisplayTitle(currentMonth);

    const navigateToMonth = (targetMonth: string) => {
      setFreshTxId(null);
      if (targetMonth !== currentMonth) {
        setMonthDir(targetMonth > currentMonth ? 'next' : 'prev');
      }
      setCurrentMonth(targetMonth);
    };

    const includedAccountIds = useMemo(() => getIncludedNetWorthAccountIds(accounts), [accounts]);

    const ledgerMonthlyBudgetCents = isBudgetEnabled
      ? resolveMonthlyBudget(monthlyBudgetCents, monthlyBudgetOverrides, currentMonth)
      : null;

    const currentMonthTransactions = useMemo(() => {
      if (isAmortizationEnabled) {
        return projectTransactionsForMonth(transactions, currentMonth);
      }
      return transactions.filter(
        (t) => typeof t.date === 'string' && t.date.startsWith(currentMonth)
      );
    }, [transactions, currentMonth, isAmortizationEnabled]);

    const displayMonthSummary = useMemo(
      () =>
        computeMonthSummary(currentMonthTransactions, transactions, {
          includedAccountIds,
          currentMonth,
          isAmortizationEnabled,
        }),
      [currentMonthTransactions, transactions, includedAccountIds, currentMonth, isAmortizationEnabled]
    );

    const cashflowOverview = useMemo(
      () =>
        computeFutureCashflowOverview({
          accounts,
          transactions,
          currentMonth,
        }),
      [accounts, transactions, currentMonth]
    );

    const handleClearFreshTx = useCallback(() => setFreshTxId(null), [setFreshTxId]);
    const handleSelectTransaction = useCallback(
      (tx: Transaction) => openTransaction(tx, transactions),
      [openTransaction, transactions]
    );

    return (
      <div
        data-tab-panel-active={active ? 'true' : 'false'}
        className={active ? 'flex min-h-0 w-full flex-1 flex-col overflow-hidden' : 'hidden'}
      >
        <div className="tab-header-enter w-full">
          <PageHeader
            title={paperMonthTitle}
            modernTitle={modernMonthTitle}
            titleTransitionKey={currentMonth}
            titleTransitionDirection={monthDir}
            onTitleClick={() => setIsMonthPickerOpen(true)}
            titleActionLabel="选择月份"
            showMonthStep={true}
            onPrevMonth={() => navigateToMonth(stepYearMonth(currentMonth, -1))}
            onNextMonth={() => navigateToMonth(stepYearMonth(currentMonth, 1))}
            showBackToToday={currentMonth !== todayMonth}
            onBackToToday={() => navigateToMonth(todayMonth)}
            onDoubleClick={() => scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
          />
        </div>

        <div
          ref={scrollRef}
          className="main-scroll-content min-h-0 w-full flex-1 overflow-x-hidden overflow-y-auto overscroll-contain p-0"
        >
          <div className="tab-page-enter w-full">
            {!isSearching && (
              <div className="tab-stagger-1 w-full">
                <BalanceSummaryCard
                  summary={displayMonthSummary}
                  monthStr={currentMonth}
                  periodDirection={monthDir}
                  isBudgetEnabled={isBudgetEnabled}
                  monthlyBudgetCents={ledgerMonthlyBudgetCents}
                  cashflowOverview={cashflowOverview}
                  isCurrentOrFutureMonth={currentMonth >= todayMonth}
                  onJumpToMonth={navigateToMonth}
                  onEditBudget={() =>
                    openBudgetModal({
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
                searchTransactions={transactions}
                offsetSourceTransactions={transactions}
                categories={categories}
                accounts={accounts}
                pageSize={15}
                freshTxId={freshTxId}
                onClearFreshTx={handleClearFreshTx}
                onSelectTransaction={handleSelectTransaction}
                onSearchStateChange={setIsSearching}
                periodKey={currentMonth}
                periodDirection={monthDir}
              />
            </div>
          </div>
        </div>

        <PaperDatePickerModal
          isOpen={isMonthPickerOpen}
          onClose={() => setIsMonthPickerOpen(false)}
          mode="month"
          value={currentMonth}
          onChange={(ym) => {
            if (ym) navigateToMonth(ym);
          }}
        />
      </div>
    );
  },
  (prev, next) => {
    if (!prev.active && !next.active) return true;
    return (
      prev.active === next.active &&
      prev.currentMonth === next.currentMonth &&
      prev.setCurrentMonth === next.setCurrentMonth &&
      prev.transactions === next.transactions &&
      prev.accounts === next.accounts &&
      prev.categories === next.categories &&
      prev.freshTxId === next.freshTxId &&
      prev.setFreshTxId === next.setFreshTxId &&
      prev.openTransaction === next.openTransaction &&
      prev.openBudgetModal === next.openBudgetModal &&
      prev.isAmortizationEnabled === next.isAmortizationEnabled &&
      prev.isBudgetEnabled === next.isBudgetEnabled &&
      prev.monthlyBudgetCents === next.monthlyBudgetCents &&
      prev.monthlyBudgetOverrides === next.monthlyBudgetOverrides
    );
  }
);

export const LedgerTabView: React.FC<LedgerTabViewProps> = ({ active }) => {
  const currentMonth = useLedgerStore((s) => s.currentMonth);
  const setCurrentMonth = useLedgerStore((s) => s.setCurrentMonth);
  const transactions = useLedgerStore((s) => s.transactions);
  const isInitialLoaded = useLedgerStore((s) => s.isInitialLoaded);
  const accounts = useAccountStore((s) => s.accounts);
  const categories = useCategoryStore((s) => s.categories);
  const freshTxId = useOverlayStore((s) => s.freshTxId);
  const setFreshTxId = useOverlayStore((s) => s.setFreshTxId);
  const openTransaction = useOverlayStore((s) => s.openTransaction);
  const openBudgetModal = useOverlayStore((s) => s.openBudgetModal);
  const isAmortizationEnabled = usePreferenceStore((s) => s.isAmortizationEnabled);
  const isBudgetEnabled = usePreferenceStore((s) => s.isBudgetEnabled);
  const monthlyBudgetCents = usePreferenceStore((s) => s.monthlyBudgetCents);
  const monthlyBudgetOverrides = usePreferenceStore((s) => s.monthlyBudgetOverrides);

  useEffect(() => {
    if (!isPerfEnabled() || !isInitialLoaded) return;
    const id = requestAnimationFrame(() => markPerf('boot.firstDataPaint'));
    return () => cancelAnimationFrame(id);
  }, [isInitialLoaded]);

  return (
    <LedgerTabContent
      active={active}
      currentMonth={currentMonth}
      setCurrentMonth={setCurrentMonth}
      transactions={transactions}
      accounts={accounts}
      categories={categories}
      freshTxId={freshTxId}
      setFreshTxId={setFreshTxId}
      openTransaction={openTransaction}
      openBudgetModal={openBudgetModal}
      isAmortizationEnabled={isAmortizationEnabled}
      isBudgetEnabled={isBudgetEnabled}
      monthlyBudgetCents={monthlyBudgetCents}
      monthlyBudgetOverrides={monthlyBudgetOverrides}
    />
  );
};
