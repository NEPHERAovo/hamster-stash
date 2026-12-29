import React, { useState, useMemo, useEffect, useRef } from 'react';
import { ChartPieIcon as PieChart } from '@phosphor-icons/react';
import type { Transaction } from '../../types/transaction';
import type { Category } from '../../types/category';
import type { Account } from '../../types/account';
import {
  type PeriodMode,
  getWeekPeriod,
  getMonthPeriod,
  getYearPeriod,
  getCustomPeriod,
  filterTransactionsByPeriod,
  computeBalanceDonutStats,
  computeCategoryDonutStats,
  computeCategoryDrilldownSnapshot,
  computePeriodTrends,
  computePeriodBalanceSummary,
} from '../../domain/finance/periodStats';
import {
  buildOffsetMap,
  filterTransactionsByIncludedAccounts,
  getIncludedNetWorthAccountIds,
} from '../../domain/finance/balanceCalculator';
import {
  computeAmortizedMonthlyAmount,
  getAmortizeConfig,
  projectTransactionsForMonth,
  projectTransactionsForYear,
} from '../../domain/finance/amortization';
import { isPlannedTransaction } from '../../domain/finance/plannedTransaction';
import { cn } from '../../utils/cn';
import { TransactionGroup } from '../ledger/TransactionGroup';
import { DonutChart } from './DonutChart';
import { MonthlyTrendBar } from './MonthlyTrendBar';
import { SpendingRankList } from './SpendingRankList';
import { CategoryDetailSubPage } from './CategoryDetailSubPage';
import { SubPageShell, SubPageBackButton } from '../layout/SubPageShell';
import { PageHeader } from '../layout/PageHeader';
import { SegToggle } from '../ui/SegToggle';
import { PaperCard } from '../ui/PaperCard';
import { PaperEmptyState } from '../ui/PaperEmptyState';
import { BudgetProgressStrip } from '../ui/BudgetProgressStrip';
import { BalanceComparisonList } from './BalanceComparisonList';
import { StatsPeriodBar } from './StatsPeriodBar';
import {
  PaperDatePickerModal,
  type DatePickerMode,
  type DateRangeValue,
} from '../ui/PaperDatePickerModal';
import { resolveMonthlyBudget, usePreferenceStore } from '../../stores/usePreferenceStore';
import { useOverlayStore } from '../../stores/useOverlayStore';
import {
  dayjs,
  type Dayjs,
  formatMonthDisplayTitle,
  stepYearMonth,
  parseLocalDate,
  todayDate,
  addDaysToToday,
} from '../../utils/date';

export type StatsDimension = 'expense' | 'income' | 'balance';

export interface CategoryDrilldownData {
  category: Category;
  periodLabel: string;
  transactions: Transaction[];
  totalExpense: number;
  categoryPercentage: number;
  previousAmount?: number;
  momRate?: number | null;
  isNew?: boolean;
  txType?: 'expense' | 'income';
  periodKey?: string;
  periodStart?: string;
  periodEnd?: string;
  mode?: PeriodMode;
}

export interface StatsViewProps {
  allTransactions: Transaction[];
  categories: Category[];
  accounts: Account[];
  showPageHeader?: boolean;
  onSelectTransaction?: (tx: Transaction) => void;
  mode?: PeriodMode;
  onModeChange?: (mode: PeriodMode) => void;
  compositionDimension?: StatsDimension;
  onCompositionDimensionChange?: (dimension: StatsDimension) => void;
  trendDimension?: StatsDimension;
  onTrendDimensionChange?: (dimension: StatsDimension) => void;
  onOpenCategoryDrilldown?: (data: CategoryDrilldownData) => void;
  onEditBudget?: (targetMonth: string, expenseCents: number, plannedExpenseCents: number) => void;
}

export const StatsView: React.FC<StatsViewProps> = ({
  allTransactions,
  categories,
  accounts,
  showPageHeader = false,
  onSelectTransaction,
  mode: controlledMode,
  onModeChange,
  compositionDimension: controlledCompDim,
  onCompositionDimensionChange,
  trendDimension: controlledTrendDim,
  onTrendDimensionChange,
  onOpenCategoryDrilldown,
  onEditBudget,
}) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [internalMode, setInternalMode] = useState<PeriodMode>('month');
  const [internalCompDimension, setInternalCompDimension] = useState<StatsDimension>(
    controlledCompDim || 'expense'
  );
  const [internalTrendDimension, setInternalTrendDimension] = useState<StatsDimension>(
    controlledTrendDim || 'expense'
  );
  const [internalDrilldown, setInternalDrilldown] = useState<CategoryDrilldownData | null>(null);

  const mode = controlledMode || internalMode;
  const setMode = onModeChange || setInternalMode;
  const compositionDimension = controlledCompDim || internalCompDimension;
  const setCompositionDimension = onCompositionDimensionChange || setInternalCompDimension;
  const trendDimension = controlledTrendDim || internalTrendDimension;
  const setTrendDimension = onTrendDimensionChange || setInternalTrendDimension;
  const handleCompositionDimensionChange = (dim: StatsDimension) => {
    setCompositionDimension(dim);
    setTrendDimension(dim);
  };

  const [currentDate, setCurrentDate] = useState<Dayjs>(() => dayjs());
  const [customRange, setCustomRange] = useState<DateRangeValue>(() => ({
    start: addDaysToToday(-29),
    end: todayDate(),
  }));
  const [isDatePickerOpen, setIsDatePickerOpen] = useState(false);

  const periodInfo = useMemo(() => {
    if (mode === 'week') {
      return getWeekPeriod(currentDate);
    }
    if (mode === 'year') {
      return getYearPeriod(currentDate.format('YYYY'));
    }
    if (mode === 'custom') {
      return getCustomPeriod(customRange.start, customRange.end);
    }
    return getMonthPeriod(currentDate.format('YYYY-MM'));
  }, [mode, currentDate, customRange]);

  const [periodTransition, setPeriodTransition] = useState<{ mode: PeriodMode; dir: 'prev' | 'next' | null }>({
    mode,
    dir: null,
  });
  const isModeSwitch = periodTransition.mode !== mode;
  const activePeriodDir = isModeSwitch ? null : periodTransition.dir;

  const shiftPeriod = (direction: 'prev' | 'next') => {
    setPeriodTransition({ mode, dir: direction });
    if (mode === 'custom') {
      const s = parseLocalDate(customRange.start);
      const e = parseLocalDate(customRange.end);
      const spanDays = Math.max(1, e.diff(s, 'day') + 1);
      const nextStart = direction === 'prev' ? s.subtract(spanDays, 'day') : e.add(1, 'day');
      const nextEnd = nextStart.add(spanDays - 1, 'day');
      setCustomRange({
        start: nextStart.format('YYYY-MM-DD'),
        end: nextEnd.format('YYYY-MM-DD'),
      });
      return;
    }
    setCurrentDate((prev) => (direction === 'prev' ? prev.subtract(1, mode) : prev.add(1, mode)));
  };

  const isAmortizationEnabled = usePreferenceStore((s) => s.isAmortizationEnabled);
  const isBudgetEnabled = usePreferenceStore((s) => s.isBudgetEnabled);
  const monthlyBudgetCents = usePreferenceStore((s) => s.monthlyBudgetCents);
  const monthlyBudgetOverrides = usePreferenceStore((s) => s.monthlyBudgetOverrides);
  const effectiveMonthlyBudgetCents =
    isBudgetEnabled && mode === 'month'
      ? resolveMonthlyBudget(monthlyBudgetCents, monthlyBudgetOverrides, periodInfo.key)
      : null;

  const includedAccountIds = useMemo(
    () => (accounts.length > 0 ? getIncludedNetWorthAccountIds(accounts) : undefined),
    [accounts]
  );

  const scopedAllTransactions = useMemo(
    () => filterTransactionsByIncludedAccounts(allTransactions, includedAccountIds),
    [allTransactions, includedAccountIds]
  );

  const precomputedPeriodContext = useMemo(() => {
    const scopedAll = scopedAllTransactions.filter((t) => !isPlannedTransaction(t));
    return {
      scopedAll,
      offsetMap: buildOffsetMap(scopedAll),
    };
  }, [scopedAllTransactions]);

  const periodTransactions = useMemo(() => {
    const postedScoped = precomputedPeriodContext.scopedAll;
    if (mode === 'month' && isAmortizationEnabled) {
      return projectTransactionsForMonth(postedScoped, periodInfo.key, precomputedPeriodContext.offsetMap);
    }
    if (mode === 'year' && isAmortizationEnabled) {
      return projectTransactionsForYear(postedScoped, periodInfo.key, precomputedPeriodContext.offsetMap);
    }
    return filterTransactionsByPeriod(postedScoped, periodInfo.start, periodInfo.end);
  }, [precomputedPeriodContext, periodInfo, mode, isAmortizationEnabled]);

  const monthPlannedExpenseCents = useMemo(() => {
    if (mode !== 'month') return 0;
    let total = 0;
    for (const t of scopedAllTransactions) {
      if (t.type !== 'expense' || !isPlannedTransaction(t)) continue;
      if (isAmortizationEnabled && getAmortizeConfig(t)) {
        total += computeAmortizedMonthlyAmount(t, periodInfo.key);
      } else if (t.date.startsWith(periodInfo.key)) {
        total += t.amount;
      }
    }
    return total;
  }, [mode, scopedAllTransactions, periodInfo.key, isAmortizationEnabled]);

  const balanceSummary = useMemo(() => {
    return computePeriodBalanceSummary(
      periodTransactions,
      allTransactions,
      periodInfo,
      mode,
      isAmortizationEnabled,
      includedAccountIds,
      precomputedPeriodContext
    );
  }, [periodTransactions, allTransactions, periodInfo, mode, isAmortizationEnabled, includedAccountIds, precomputedPeriodContext]);

  const { items: donutItems, totalAmount, circumference } = useMemo(() => {
    if (compositionDimension === 'balance') {
      return computeBalanceDonutStats(balanceSummary);
    }

    const res = computeCategoryDonutStats(
      periodTransactions,
      categories,
      allTransactions,
      isAmortizationEnabled,
      periodInfo.key,
      mode,
      compositionDimension,
      includedAccountIds,
      precomputedPeriodContext
    );
    return { items: res.items, totalAmount: res.totalAmount, circumference: res.circumference };
  }, [compositionDimension, balanceSummary, periodTransactions, categories, allTransactions, isAmortizationEnabled, periodInfo.key, mode, includedAccountIds, precomputedPeriodContext]);

  const isCompositionEmpty = useMemo(() => {
    if (compositionDimension === 'balance') {
      return balanceSummary.income === 0 && balanceSummary.expense === 0;
    }
    return totalAmount === 0;
  }, [compositionDimension, balanceSummary, totalAmount]);

  const prevEmptyRef = useRef(isCompositionEmpty);
  const shouldAnimateEmpty = prevEmptyRef.current !== isCompositionEmpty && isCompositionEmpty;

  useEffect(() => {
    prevEmptyRef.current = isCompositionEmpty;
  }, [isCompositionEmpty]);

  const [trendOffset, setTrendOffset] = useState<number>(0);

  useEffect(() => {
    setTrendOffset(0);
  }, [periodInfo.key, mode]);

  const trendTargetKey = useMemo(() => {
    if (mode === 'custom') return periodInfo.key;
    if (trendOffset === 0) return periodInfo.key;
    if (mode === 'month') return stepYearMonth(periodInfo.key, trendOffset);
    if (mode === 'year') {
      const y = parseInt(periodInfo.key, 10) + trendOffset;
      return y.toString();
    }
    const d = parseLocalDate(periodInfo.key).add(trendOffset, 'week');
    return d.format('YYYY-MM-DD');
  }, [periodInfo.key, trendOffset, mode]);

  const trends = useMemo(() => {
    return computePeriodTrends(
      allTransactions,
      mode,
      trendTargetKey,
      mode === 'year' ? 5 : 6,
      isAmortizationEnabled,
      trendDimension,
      includedAccountIds,
      precomputedPeriodContext
    );
  }, [allTransactions, mode, trendTargetKey, isAmortizationEnabled, trendDimension, includedAccountIds, precomputedPeriodContext]);

  const trendPageStep = mode === 'year' ? 5 : 6;
  const stepTrendOffset = (delta: number) => {
    if (mode === 'custom') return;
    setTrendOffset((prev) => Math.min(0, prev + delta));
  };
  const canStepTrendNext = mode !== 'custom' && trendOffset < 0;

  const customSpanDays =
    mode === 'custom'
      ? Math.max(1, parseLocalDate(periodInfo.end).diff(parseLocalDate(periodInfo.start), 'day') + 1)
      : 0;

  const MODE_META: Record<PeriodMode, { unit: string; diff: string; current: string; prefix: string; picker: DatePickerMode }> = {
    week: { unit: '周', diff: '较上周', current: '本周', prefix: '周度', picker: 'date' },
    month: { unit: '月', diff: '较上月', current: '本月', prefix: '月度', picker: 'month' },
    year: { unit: '年', diff: '较上年', current: '今年', prefix: '年度', picker: 'year' },
    custom: {
      unit: '月',
      diff: customSpanDays <= 14 ? '较前日' : '较上段',
      current: '本月',
      prefix: '自定义',
      picker: 'range',
    },
  };
  const DIM_META: Record<StatsDimension, { trend: string; comp: string; center: string; empty: string }> = {
    expense: { trend: '支出趋势', comp: '支出构成', center: '总支出', empty: '本周期暂无支出记录' },
    income: { trend: '收入趋势', comp: '收入构成', center: '总收入', empty: '本周期暂无收入记录' },
    balance: { trend: '结余趋势', comp: '收支对比', center: '净结余', empty: '本周期暂无收支记录' },
  };
  const modeMeta = MODE_META[mode];
  const dimMeta = DIM_META[compositionDimension];
  const trendTitle = `${modeMeta.prefix}${DIM_META[trendDimension].trend}`;
  const trendBarColor =
    trendDimension === 'expense' ? 'var(--color-expense)' : 'var(--color-income)';

  const weekBadge = useMemo(() => {
    if (mode !== 'week') return null;
    const today = dayjs();
    const thisWeek = getWeekPeriod(today);
    if (periodInfo.start === thisWeek.start) return '本周';
    const lastWeek = getWeekPeriod(today.subtract(1, 'week'));
    if (periodInfo.start === lastWeek.start) return '上周';
    return null;
  }, [mode, periodInfo.start]);

  const isCurrentPeriod = useMemo(() => {
    const today = dayjs();
    if (mode === 'week') {
      return periodInfo.start === getWeekPeriod(today).start;
    }
    if (mode === 'month') {
      return periodInfo.key === today.format('YYYY-MM');
    }
    if (mode === 'year') {
      return periodInfo.key === today.format('YYYY');
    }
    return true;
  }, [mode, periodInfo.key, periodInfo.start]);

  const handleJumpCurrentPeriod = () => {
    const today = dayjs();
    const todayStart = today.format('YYYY-MM-DD');
    setPeriodTransition({
      mode,
      dir: todayStart >= periodInfo.start ? 'next' : 'prev',
    });
    setCurrentDate(today);
  };

  const { paperPeriodTitle, modernPeriodTitle } = useMemo(() => {
    if (mode === 'month') {
      const { paperTitle, modernTitle } = formatMonthDisplayTitle(periodInfo.key);
      return { paperPeriodTitle: paperTitle, modernPeriodTitle: modernTitle };
    }
    if (mode === 'year') {
      return {
        paperPeriodTitle: `Year ${periodInfo.key}`,
        modernPeriodTitle: `${periodInfo.key} 年`,
      };
    }
    if (mode === 'week' || mode === 'custom') {
      const [sy, sm, sd] = periodInfo.start.split('-');
      const [ey, em, ed] = periodInfo.end.split('-');
      const title =
        sy !== ey ? `${sy}.${sm}.${sd} – ${ey}.${em}.${ed}` : `${sy}年 ${sm}.${sd}–${em}.${ed}`;
      return { paperPeriodTitle: title, modernPeriodTitle: title };
    }
    return { paperPeriodTitle: periodInfo.label, modernPeriodTitle: periodInfo.label };
  }, [mode, periodInfo]);

  let datePickerValue = currentDate.format('YYYY-MM-DD');
  if (mode === 'month') datePickerValue = currentDate.format('YYYY-MM');
  else if (mode === 'year') datePickerValue = currentDate.format('YYYY');

  const handleSelectCategory = (categoryId: string) => {
    const activeTxType: 'expense' | 'income' =
      compositionDimension === 'income' ? 'income' : 'expense';
    const statItem = donutItems.find((d) => d.categoryId === categoryId);
    const targetCategory: Category =
      categories.find((c) => c.id === categoryId) ?? {
        id: categoryId,
        name: statItem?.name || '其他',
        type: activeTxType,
        icon: statItem?.icon || 'squares-four',
        color: statItem?.color || 'var(--cat-edu)',
        sortOrder: 999,
        createdAt: '',
        updatedAt: '',
      };
    const catTxs = periodTransactions.filter(
      (tx) =>
        tx.categoryId === categoryId &&
        tx.type === activeTxType &&
        (activeTxType === 'expense' || !tx.offsetTransactionId)
    );
    const drilldownData: CategoryDrilldownData = {
      category: targetCategory,
      periodLabel: periodInfo.label,
      transactions: catTxs,
      totalExpense: statItem ? statItem.amount : 0,
      categoryPercentage: statItem ? statItem.percentage : 0,
      previousAmount: statItem?.previousAmount,
      momRate: statItem?.momRate,
      isNew: statItem?.isNew,
      txType: activeTxType,
      periodKey: periodInfo.key,
      periodStart: periodInfo.start,
      periodEnd: periodInfo.end,
      mode,
    };
    if (onOpenCategoryDrilldown) {
      onOpenCategoryDrilldown(drilldownData);
    } else {
      setInternalDrilldown(drilldownData);
    }
  };

  const liveInternalDrilldown = useMemo<CategoryDrilldownData | null>(() => {
    if (!internalDrilldown) return null;
    if (!internalDrilldown.periodStart || !internalDrilldown.periodEnd) {
      return internalDrilldown;
    }
    const snapshot = computeCategoryDrilldownSnapshot({
      category: internalDrilldown.category,
      periodStart: internalDrilldown.periodStart,
      periodEnd: internalDrilldown.periodEnd,
      periodKey: internalDrilldown.periodKey,
      mode: internalDrilldown.mode ?? mode,
      txType: internalDrilldown.txType,
      allTransactions,
      categories,
      includedAccountIds,
      isAmortizationEnabled,
    });
    return { ...internalDrilldown, ...snapshot };
  }, [
    internalDrilldown,
    mode,
    allTransactions,
    categories,
    includedAccountIds,
    isAmortizationEnabled,
  ]);

  const handleSelectTx =
    onSelectTransaction ?? ((tx: Transaction) => useOverlayStore.getState().openTransaction(tx, allTransactions));

  const periodModeToggle = (
    <SegToggle
      options={[
        { value: 'week', label: '周' },
        { value: 'month', label: '月' },
        { value: 'year', label: '年' },
        { value: 'custom', label: '自定义' },
      ]}
      value={mode}
      onChange={(val) => setMode(val as PeriodMode)}
      size="sm"
      fullWidth={false}
    />
  );

  let periodTitleAnim = '';
  let periodBodyAnim = '';
  if (activePeriodDir === 'next') {
    periodTitleAnim = 'period-title-next';
    periodBodyAnim = 'period-shift-next';
  } else if (activePeriodDir === 'prev') {
    periodTitleAnim = 'period-title-prev';
    periodBodyAnim = 'period-shift-prev';
  } else if (isModeSwitch) {
    periodBodyAnim = 'filter-fade-enter';
  }

  const [cachedDrilldown, setCachedDrilldown] = useState<CategoryDrilldownData | null>(null);
  if (liveInternalDrilldown && liveInternalDrilldown !== cachedDrilldown) {
    setCachedDrilldown(liveInternalDrilldown);
  }
  const displayDrilldown = liveInternalDrilldown ?? cachedDrilldown;

  return (
    <div className="flex size-full min-h-0 flex-col">
      {showPageHeader && (
        <div className="tab-header-enter w-full">
          <PageHeader
            title="Statistics"
            modernTitle="统计"
            onDoubleClick={() => scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' })}
            rightAction={periodModeToggle}
          />
        </div>
      )}

      {!showPageHeader && !controlledMode && (
        <div className="tab-header-enter flex shrink-0 justify-center px-4 pt-2 pb-1.5">
          {periodModeToggle}
        </div>
      )}

      <StatsPeriodBar
        transitionKey={`${mode}-${periodInfo.key}`}
        paperPeriodTitle={paperPeriodTitle}
        modernPeriodTitle={modernPeriodTitle}
        weekBadge={weekBadge}
        periodTitleAnim={periodTitleAnim}
        isCurrentPeriod={isCurrentPeriod}
        currentPeriodLabel={modeMeta.current}
        onPrev={() => shiftPeriod('prev')}
        onNext={() => shiftPeriod('next')}
        onJumpCurrent={handleJumpCurrentPeriod}
        onOpenDatePicker={() => setIsDatePickerOpen(true)}
      />

      <div
        ref={scrollRef}
        className="main-scroll-content flex min-h-0 flex-1 flex-col gap-3.5 overflow-x-hidden overflow-y-auto overscroll-contain px-4 pt-3.5"
      >
        <div className="tab-page-enter flex flex-col gap-3.5">
        <div className="tab-stagger-1 flex flex-col gap-2">
        <PaperCard
          rounded="md"
          padding="none"
          className="w-full space-y-3.5 p-3.5 shadow-xs select-none sm:p-5"
        >
          <div className="flex items-center justify-between gap-2 select-none">
            <span className="truncate text-[13px] font-semibold tracking-tight text-(--ink-primary)">
              {dimMeta.comp}
            </span>
            <div className="shrink-0">
              <SegToggle
                options={[
                  { value: 'expense', label: '支出' },
                  { value: 'income', label: '收入' },
                  { value: 'balance', label: '结余' },
                ]}
                value={compositionDimension}
                onChange={(dim) => handleCompositionDimensionChange(dim as StatsDimension)}
                size="sm"
                fullWidth={false}
              />
            </div>
          </div>

          <div key={`${mode}-${periodInfo.key}`} className={cn('space-y-3.5', periodBodyAnim)}>

          {isBudgetEnabled &&
            mode === 'month' &&
            compositionDimension === 'expense' &&
            typeof effectiveMonthlyBudgetCents === 'number' &&
            effectiveMonthlyBudgetCents > 0 && (
              <BudgetProgressStrip
                budgetCents={effectiveMonthlyBudgetCents}
                expenseCents={balanceSummary.expense}
                plannedExpenseCents={monthPlannedExpenseCents}
                showUsedPercent
                onEdit={
                  onEditBudget
                    ? () => onEditBudget(periodInfo.key, balanceSummary.expense, monthPlannedExpenseCents)
                    : () =>
                        useOverlayStore.getState().openBudgetModal({
                          month: periodInfo.key,
                          expenseCents: balanceSummary.expense,
                          plannedExpenseCents: monthPlannedExpenseCents,
                        })
                }
                className="border-y border-dashed border-(--rule-hairline)/70 py-2"
              />
            )}

          {isCompositionEmpty ? (
            <PaperEmptyState
              icon={PieChart}
              title={dimMeta.empty}
              variant="plain"
              animate={shouldAnimateEmpty}
            />
          ) : (
            <>
              <div className="py-1">
                <DonutChart
                  items={donutItems}
                  totalAmount={totalAmount}
                  circumference={circumference}
                  periodKey={`${periodInfo.key}-${compositionDimension}`}
                  centerLabel={dimMeta.center}
                  onSelectCategory={compositionDimension === 'balance' ? undefined : handleSelectCategory}
                />
              </div>

              <div className="border-t border-(--rule-hairline)/60 pt-1">
                {compositionDimension === 'balance' ? (
                  <BalanceComparisonList summary={balanceSummary} />
                ) : (
                  <SpendingRankList
                    items={donutItems}
                    totalExpense={totalAmount}
                    onSelectCategory={handleSelectCategory}
                    txType={compositionDimension}
                  />
                )}
              </div>
            </>
          )}
          </div>
        </PaperCard>
      </div>

      <div className="tab-stagger-2">
        <MonthlyTrendBar
          title={trendTitle}
          trends={trends}
          barColor={trendBarColor}
          dimension={trendDimension}
          onDimensionChange={setTrendDimension}
          onStepPrev={mode !== 'custom' ? () => stepTrendOffset(-1) : undefined}
          onStepNext={mode !== 'custom' ? () => stepTrendOffset(1) : undefined}
          onSwipePrev={mode !== 'custom' ? () => stepTrendOffset(-trendPageStep) : undefined}
          onSwipeNext={mode !== 'custom' ? () => stepTrendOffset(trendPageStep) : undefined}
          onResetLatest={canStepTrendNext ? () => setTrendOffset(0) : undefined}
          canStepNext={canStepTrendNext}
          stepUnitLabel={modeMeta.unit}
          diffLabel={modeMeta.diff}
          invertDiffColor={trendDimension === 'expense'}
        />
      </div>

      <div className="tab-stagger-3 flex flex-col gap-1.5 pt-1">
        <div className="flex items-center justify-between px-1 select-none">
          <span className="text-xs font-semibold text-(--ink-secondary)">
            周期账单
          </span>
          <span className="font-mono text-[11px] text-(--ink-tertiary)">
            共 {periodTransactions.length} 笔
          </span>
        </div>

        <TransactionGroup
          transactions={periodTransactions}
          offsetSourceTransactions={allTransactions}
          categories={categories}
          accounts={accounts}
          onSelectTransaction={handleSelectTx}
          pageSize={12}
          contained
          showFullDate={mode !== 'month'}
          periodKey={`${mode}-${periodInfo.key}`}
          periodDirection={activePeriodDir}
        />
      </div>
      </div>
      </div>

      <SubPageShell
        isOpen={Boolean(liveInternalDrilldown)}
        onClose={() => setInternalDrilldown(null)}
        header={
          <PageHeader
            title={displayDrilldown?.category.name || '分类明细'}
            centerTitle={true}
            leftAction={<SubPageBackButton label="统计" />}
          />
        }
      >
        {displayDrilldown && (
          <CategoryDetailSubPage
            data={displayDrilldown}
            allTransactions={allTransactions}
            categories={categories}
            accounts={accounts}
            onSelectTransaction={handleSelectTx}
          />
        )}
      </SubPageShell>
      <PaperDatePickerModal
        isOpen={isDatePickerOpen}
        onClose={() => setIsDatePickerOpen(false)}
        mode={modeMeta.picker}
        value={datePickerValue}
        onChange={(val) => {
          let parsed = parseLocalDate(val);
          if (mode === 'month') {
            parsed = parseLocalDate(`${val}-01`);
          } else if (mode === 'year') {
            parsed = parseLocalDate(`${val}-01-01`);
          }
          if (parsed.isValid()) {
            const nextStart = parsed.format('YYYY-MM-DD');
            setPeriodTransition({
              mode,
              dir: nextStart >= periodInfo.start ? 'next' : 'prev',
            });
            setCurrentDate(parsed);
          }
        }}
        rangeValue={customRange}
        onRangeChange={(range) => {
          setPeriodTransition({
            mode,
            dir: range.start >= customRange.start ? 'next' : 'prev',
          });
          setCustomRange(range);
        }}
      />
    </div>
  );
};

export default StatsView;
