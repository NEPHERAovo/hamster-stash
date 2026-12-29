import React, { useMemo, useRef, useState } from 'react';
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

export interface LedgerTabViewProps {
  active: boolean;
}

export const LedgerTabView: React.FC<LedgerTabViewProps> = ({ active }) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const { currentMonth, setCurrentMonth, transactions } = useLedgerStore();
  const accounts = useAccountStore((s) => s.accounts);
  const categories = useCategoryStore((s) => s.categories);
  const { freshTxId, setFreshTxId, openTransaction, openBudgetModal } = useOverlayStore();
  const {
    isAmortizationEnabled,
    isBudgetEnabled,
    monthlyBudgetCents,
    monthlyBudgetOverrides,
  } = usePreferenceStore();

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
              onClearFreshTx={() => setFreshTxId(null)}
              onSelectTransaction={(tx) => openTransaction(tx, transactions)}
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
};
