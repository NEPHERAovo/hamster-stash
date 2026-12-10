import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  CaretLeftIcon as ChevronLeft,
  CaretRightIcon as ChevronRight,
  CaretDownIcon,
  ChartPieIcon as PieChart,
} from '@phosphor-icons/react';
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
  computePeriodTrends,
  computePeriodBalanceSummary,
} from '../../domain/finance/periodStats';
import {
  centsToYuan,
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
import { PaperButton } from '../ui/PaperButton';
import { PaperCard } from '../ui/PaperCard';
import { PaperIconButton } from '../ui/PaperIconButton';
import { PaperEmptyState } from '../ui/PaperEmptyState';
import { BudgetProgressStrip } from '../ui/BudgetProgressStrip';
import {
  PaperDatePickerModal,
  type DatePickerMode,
  type DateRangeValue,
} from '../ui/PaperDatePickerModal';
import { resolveMonthlyBudget, usePreferenceStore } from '../../stores/usePreferenceStore';
import {
  dayjs,
  type Dayjs,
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

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const SHORT_MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export const StatsView: React.FC<StatsViewProps> = ({
  allTransactions,
  categories,
  accounts,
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
  const [filteredTxCount, setFilteredTxCount] = useState<number | null>(null);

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

  const handlePrevPeriod = () => {
    setPeriodTransition({ mode, dir: 'prev' });
    if (mode === 'custom') {
      const s = parseLocalDate(customRange.start);
      const e = parseLocalDate(customRange.end);
      const spanDays = Math.max(1, e.diff(s, 'day') + 1);
      const prevEnd = s.subtract(1, 'day');
      const prevStart = prevEnd.subtract(spanDays - 1, 'day');
      setCustomRange({
        start: prevStart.format('YYYY-MM-DD'),
        end: prevEnd.format('YYYY-MM-DD'),
      });
      return;
    }
    setCurrentDate((prev) => prev.subtract(1, mode));
  };

  const handleNextPeriod = () => {
    setPeriodTransition({ mode, dir: 'next' });
    if (mode === 'custom') {
      const s = parseLocalDate(customRange.start);
      const e = parseLocalDate(customRange.end);
      const spanDays = Math.max(1, e.diff(s, 'day') + 1);
      const nextStart = e.add(1, 'day');
      const nextEnd = nextStart.add(spanDays - 1, 'day');
      setCustomRange({
        start: nextStart.format('YYYY-MM-DD'),
        end: nextEnd.format('YYYY-MM-DD'),
      });
      return;
    }
    setCurrentDate((prev) => prev.add(1, mode));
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

  const periodTransactions = useMemo(() => {
    const postedScoped = scopedAllTransactions.filter((t) => !isPlannedTransaction(t));
    if (mode === 'month' && isAmortizationEnabled) {
      return projectTransactionsForMonth(postedScoped, periodInfo.key);
    }
    if (mode === 'year' && isAmortizationEnabled) {
      return projectTransactionsForYear(postedScoped, periodInfo.key);
    }
    return filterTransactionsByPeriod(postedScoped, periodInfo.start, periodInfo.end);
  }, [scopedAllTransactions, periodInfo, mode, isAmortizationEnabled]);

  const excludedAccountCount = useMemo(
    () => accounts.filter((a) => !a.isArchived && a.includeInNetWorth === false).length,
    [accounts]
  );

  const hasActiveAmortizationInPeriod = useMemo(
    () =>
      isAmortizationEnabled &&
      (mode === 'month' || mode === 'year') &&
      periodTransactions.some((t) => Boolean(getAmortizeConfig(t))),
    [isAmortizationEnabled, mode, periodTransactions]
  );

  useEffect(() => {
    setFilteredTxCount(null);
  }, [periodInfo.key, mode]);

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
      includedAccountIds
    );
  }, [periodTransactions, allTransactions, periodInfo, mode, isAmortizationEnabled, includedAccountIds]);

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
      includedAccountIds
    );
    return { items: res.items, totalAmount: res.totalAmount, circumference: res.circumference };
  }, [compositionDimension, balanceSummary, periodTransactions, categories, allTransactions, isAmortizationEnabled, periodInfo.key, mode, includedAccountIds]);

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
  }, [periodInfo.key, mode, trendDimension]);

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
      includedAccountIds
    );
  }, [allTransactions, mode, trendTargetKey, isAmortizationEnabled, trendDimension, includedAccountIds]);

  const trendPageStep = mode === 'year' ? 5 : 6;

  const handleStepTrendPrev = () => {
    if (mode === 'custom') return;
    setTrendOffset((prev) => prev - 1);
  };

  const handleStepTrendNext = () => {
    if (mode === 'custom') return;
    setTrendOffset((prev) => Math.min(0, prev + 1));
  };

  const handleSwipeTrendPrev = () => {
    if (mode === 'custom') return;
    setTrendOffset((prev) => prev - trendPageStep);
  };

  const handleSwipeTrendNext = () => {
    if (mode === 'custom') return;
    setTrendOffset((prev) => Math.min(0, prev + trendPageStep));
  };

  const canStepTrendNext = mode !== 'custom' && trendOffset < 0;

  const customSpanDays = useMemo(() => {
    if (mode !== 'custom') return 0;
    const s = parseLocalDate(periodInfo.start);
    const e = parseLocalDate(periodInfo.end);
    return Math.max(1, e.diff(s, 'day') + 1);
  }, [mode, periodInfo.start, periodInfo.end]);

  let trendStepUnit = '月';
  let trendDiffLabel = '较上月';
  let periodDiffColumnLabel = '较上月';
  if (mode === 'week') {
    trendStepUnit = '周';
    trendDiffLabel = '较上周';
    periodDiffColumnLabel = '较上周';
  } else if (mode === 'year') {
    trendStepUnit = '年';
    trendDiffLabel = '较上年';
    periodDiffColumnLabel = '较上年';
  } else if (mode === 'custom') {
    trendDiffLabel = customSpanDays <= 14 ? '较前日' : '较上段';
    periodDiffColumnLabel = '较上期';
  }

  const trendTitle = useMemo(() => {
    let prefix = '月度';
    if (mode === 'week') prefix = '周度';
    else if (mode === 'year') prefix = '年度';
    else if (mode === 'custom') prefix = '自定义';

    let suffix = '支出趋势';
    if (trendDimension === 'income') suffix = '收入趋势';
    else if (trendDimension === 'balance') suffix = '结余趋势';

    return `${prefix}${suffix}`;
  }, [mode, trendDimension]);

  const compositionTitle = useMemo(() => {
    if (compositionDimension === 'income') return '收入构成';
    if (compositionDimension === 'balance') return '收支对比';
    return '支出构成';
  }, [compositionDimension]);

  const donutCenterLabel = useMemo(() => {
    if (compositionDimension === 'income') return '总收入';
    if (compositionDimension === 'balance') return '净结余';
    return '总支出';
  }, [compositionDimension]);

  const trendBarColor =
    trendDimension === 'expense' ? 'var(--color-expense)' : 'var(--color-income)';

  const emptyTitle = useMemo(() => {
    if (compositionDimension === 'income') return '本周期暂无收入记录';
    if (compositionDimension === 'balance') return '本周期暂无收支记录';
    return '本周期暂无支出记录';
  }, [compositionDimension]);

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
      const parts = periodInfo.key.split('-');
      const y = parts[0];
      const mIdx = parseInt(parts[1] || '1', 10) - 1;
      return {
        paperPeriodTitle: `${MONTH_NAMES[mIdx] || parts[1]} ${y}`,
        modernPeriodTitle: `${SHORT_MONTH_NAMES[mIdx] || parts[1]}, ${y}`,
      };
    }
    if (mode === 'year') {
      return {
        paperPeriodTitle: `Year ${periodInfo.key}`,
        modernPeriodTitle: `${periodInfo.key} 年`,
      };
    }
    if (mode === 'week') {
      const [sy, sm, sd] = periodInfo.start.split('-');
      const [ey, em, ed] = periodInfo.end.split('-');
      const title =
        sy !== ey ? `${sy}.${sm}.${sd} – ${ey}.${em}.${ed}` : `${sy} · ${sm}.${sd} – ${em}.${ed}`;
      return { paperPeriodTitle: title, modernPeriodTitle: title };
    }
    if (mode === 'custom') {
      const [sy, sm, sd] = periodInfo.start.split('-');
      const [ey, em, ed] = periodInfo.end.split('-');
      const baseTitle =
        sy !== ey ? `${sy}.${sm}.${sd} – ${ey}.${em}.${ed}` : `${sy} · ${sm}.${sd} – ${em}.${ed}`;
      const title = `${baseTitle} · ${customSpanDays}天`;
      return { paperPeriodTitle: title, modernPeriodTitle: title };
    }
    return { paperPeriodTitle: periodInfo.label, modernPeriodTitle: periodInfo.label };
  }, [mode, periodInfo, customSpanDays]);

  const datePickerMode: DatePickerMode = useMemo(() => {
    if (mode === 'custom') return 'range';
    if (mode === 'month') return 'month';
    if (mode === 'year') return 'year';
    return 'date';
  }, [mode]);

  const datePickerValue = useMemo(() => {
    if (mode === 'month') return currentDate.format('YYYY-MM');
    if (mode === 'year') return currentDate.format('YYYY');
    return currentDate.format('YYYY-MM-DD');
  }, [mode, currentDate]);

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
    const activeTxType: 'expense' | 'income' =
      internalDrilldown.txType ??
      (internalDrilldown.category.type === 'income' ? 'income' : 'expense');
    const categoryId = internalDrilldown.category.id;
    const latestCat = categories.find((c) => c.id === categoryId) ?? internalDrilldown.category;
    const statItem = donutItems.find((d) => d.categoryId === categoryId);
    const catTxs = periodTransactions.filter(
      (tx) =>
        tx.categoryId === categoryId &&
        tx.type === activeTxType &&
        (activeTxType === 'expense' || !tx.offsetTransactionId)
    );
    return {
      ...internalDrilldown,
      category: latestCat,
      transactions: catTxs,
      totalExpense: statItem ? statItem.amount : 0,
      categoryPercentage: statItem ? statItem.percentage : 0,
      previousAmount: statItem?.previousAmount,
      momRate: statItem?.momRate,
      isNew: statItem?.isNew,
    };
  }, [internalDrilldown, categories, donutItems, periodTransactions]);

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

  return (
    <div className="flex size-full min-h-0 flex-col">
      {!controlledMode && (
        <div className="tab-header-enter flex shrink-0 justify-center px-4 pt-2 pb-1.5">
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
        </div>
      )}

      <div className="tab-header-enter flex shrink-0 items-center justify-between border-b border-(--rule-hairline)/60 bg-(--paper-base) px-4 py-1.5 select-none">
        <PaperIconButton
          icon={ChevronLeft}
          onClick={handlePrevPeriod}
          title="上一期"
          aria-label="上一期"
        />

        <PaperButton
          variant="ghost"
          size="sm"
          onClick={() => setIsDatePickerOpen(true)}
          className="group h-auto max-w-[calc(100%-88px)] min-w-0 gap-1.5 border-0 px-2.5 py-1 font-normal hover:bg-(--paper-sunken)/70"
          title="点击选择日期"
        >
          <span
            key={`${mode}-${periodInfo.key}`}
            className={cn('inline-flex min-w-0 items-center gap-1.5', periodTitleAnim)}
          >
            <span className="truncate font-serif text-lg tracking-tight text-(--ink-solid) not-italic sm:text-xl">
              {paperPeriodTitle === modernPeriodTitle ? (
                paperPeriodTitle
              ) : (
                <>
                  <span className="skin-paper-only">{paperPeriodTitle}</span>
                  <span className="skin-modern-only">{modernPeriodTitle}</span>
                </>
              )}
            </span>
            {weekBadge && (
              <span className="shrink-0 rounded-(--badge-radius) bg-(--paper-sunken) px-1.5 py-0.5 font-mono text-[10px] text-(--ink-secondary)">
                {weekBadge}
              </span>
            )}
          </span>
          <CaretDownIcon className="size-3.5 shrink-0 text-(--ink-tertiary) transition-transform group-hover:text-(--ink-primary)" />
        </PaperButton>

        <div className="flex shrink-0 items-center gap-1">
          {!isCurrentPeriod && (
            <PaperButton
              type="button"
              variant="ghost"
              size="xs"
              onClick={handleJumpCurrentPeriod}
              className="px-1.5 text-[11px] text-(--color-accent)"
            >
              回本期
            </PaperButton>
          )}
          <PaperIconButton
            icon={ChevronRight}
            onClick={handleNextPeriod}
            title="下一期"
            aria-label="下一期"
          />
        </div>
      </div>

      <div className="main-scroll-content flex min-h-0 flex-1 flex-col gap-3.5 overflow-x-hidden overflow-y-auto overscroll-contain px-4 pt-3.5">
        <div className="tab-page-enter flex flex-col gap-3.5">
        {(excludedAccountCount > 0 || hasActiveAmortizationInPeriod) && (
          <div className="flex flex-wrap items-center gap-1.5 px-0.5 font-mono text-[10px] text-(--ink-tertiary) select-none">
            {excludedAccountCount > 0 && (
              <span className="rounded-(--badge-radius) bg-(--paper-sunken) px-2 py-0.5">
                已排除 {excludedAccountCount} 账户
              </span>
            )}
            {hasActiveAmortizationInPeriod && (
              <span className="rounded-(--badge-radius) bg-(--paper-sunken) px-2 py-0.5">
                分期分摊口径
              </span>
            )}
          </div>
        )}
        <div className="tab-stagger-1 flex flex-col gap-2">
        <PaperCard
          rounded="md"
          padding="none"
          className="w-full space-y-3.5 p-3.5 shadow-xs select-none sm:p-5"
        >
          <div className="flex items-center justify-between gap-2 select-none">
            <span className="truncate text-[13px] font-semibold tracking-tight text-(--ink-primary)">
              {compositionTitle}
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
                    : undefined
                }
                className="border-y border-dashed border-(--rule-hairline)/70 py-2"
              />
            )}

          {isCompositionEmpty ? (
            <PaperEmptyState
              icon={PieChart}
              title={emptyTitle}
              variant="plain"
              animate={shouldAnimateEmpty}
            />
          ) : (
            <>
              <div className="flex items-center justify-center py-1">
                <DonutChart
                  items={donutItems}
                  totalAmount={totalAmount}
                  circumference={circumference}
                  periodKey={`${periodInfo.key}-${compositionDimension}`}
                  centerLabel={donutCenterLabel}
                  onSelectCategory={compositionDimension === 'balance' ? undefined : handleSelectCategory}
                />
              </div>

              <div className="border-t border-(--rule-hairline)/60 pt-1">
                {compositionDimension === 'balance' ? (
                  <div className="divide-y divide-dashed divide-(--rule-hairline)/60 pt-0.5 text-xs">
                    {(() => {
                      const incomeDiff = balanceSummary.income - balanceSummary.previousIncome;
                      const expenseDiff = balanceSummary.expense - balanceSummary.previousExpense;
                      const balanceDiff = balanceSummary.netBalance - balanceSummary.previousNetBalance;

                      const formatDiff = (diff: number) => {
                        if (diff > 0) return `+¥${centsToYuan(diff)}`;
                        if (diff < 0) return `-¥${centsToYuan(Math.abs(diff))}`;
                        return '持平';
                      };

                      const getDiffColor = (type: 'income' | 'expense' | 'balance', diff: number) => {
                        if (diff === 0) return 'text-(--ink-tertiary)';
                        if (type === 'expense') {
                          if (diff > 0) return 'text-(--color-expense)';
                          return 'text-(--color-income)';
                        }
                        if (diff > 0) return 'text-(--color-income)';
                        return 'text-(--color-expense)';
                      };

                      return (
                        <>
                          <div className="flex items-center justify-between px-1 pb-1 font-mono text-[10px] text-(--ink-faint)">
                            <span>项目</span>
                            <div className="flex items-center gap-2">
                              <span className="min-w-18 text-right">{periodDiffColumnLabel}</span>
                              <span className="min-w-20 text-right">本期</span>
                            </div>
                          </div>
                          <div className="flex items-center justify-between px-1 py-2">
                            <div className="flex items-center gap-2">
                              <span className="size-2.5 rounded-(--badge-radius) bg-(--color-income)" />
                              <span className="font-medium text-(--ink-primary)">总收入</span>
                            </div>
                            <div className="flex items-center gap-2 font-mono tabular-nums">
                              <span className={cn('min-w-18 text-right text-[11px] font-medium tabular-nums', getDiffColor('income', incomeDiff))}>
                                {formatDiff(incomeDiff)}
                              </span>
                              <span className="min-w-20 text-right text-[13px] font-semibold text-(--ink-primary) tabular-nums">
                                ¥{centsToYuan(balanceSummary.income)}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center justify-between px-1 py-2">
                            <div className="flex items-center gap-2">
                              <span className="size-2.5 rounded-(--badge-radius) bg-(--color-expense)" />
                              <span className="font-medium text-(--ink-primary)">净支出</span>
                            </div>
                            <div className="flex items-center gap-2 font-mono tabular-nums">
                              <span className={cn('min-w-18 text-right text-[11px] font-medium tabular-nums', getDiffColor('expense', expenseDiff))}>
                                {formatDiff(expenseDiff)}
                              </span>
                              <span className="min-w-20 text-right text-[13px] font-semibold text-(--ink-primary) tabular-nums">
                                ¥{centsToYuan(balanceSummary.expense)}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center justify-between px-1 py-2">
                            <div className="flex items-center gap-2">
                              <span className="size-2.5 rounded-(--badge-radius) bg-(--ink-solid)" />
                              <span className="font-medium text-(--ink-primary)">净结余</span>
                            </div>
                            <div className="flex items-center gap-2 font-mono tabular-nums">
                              <span className={cn('min-w-18 text-right text-[11px] font-medium tabular-nums', getDiffColor('balance', balanceDiff))}>
                                {formatDiff(balanceDiff)}
                              </span>
                              <span
                                className={cn(
                                  'min-w-20 text-right text-[13px] font-semibold tabular-nums',
                                  balanceSummary.netBalance >= 0 ? 'text-(--color-income)' : 'text-(--color-expense)'
                                )}
                              >
                                {balanceSummary.netBalance < 0
                                  ? `-¥${centsToYuan(Math.abs(balanceSummary.netBalance))}`
                                  : `¥${centsToYuan(balanceSummary.netBalance)}`}
                              </span>
                            </div>
                          </div>

                          <div className="flex items-center justify-between px-1 py-2">
                            <div className="flex items-center gap-2">
                              <span className="size-2.5" />
                              <span className="font-medium text-(--ink-secondary)">结余储蓄率</span>
                            </div>
                            <div className="flex items-center gap-2 font-mono tabular-nums">
                              <span className="min-w-20 text-right text-[13px] font-semibold text-(--ink-primary) tabular-nums">
                                {balanceSummary.savingsRate}%
                              </span>
                            </div>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                ) : (
                  <SpendingRankList
                    items={donutItems}
                    totalExpense={totalAmount}
                    onSelectCategory={handleSelectCategory}
                    txType={compositionDimension}
                    diffLabel={periodDiffColumnLabel}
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
          onStepPrev={mode !== 'custom' ? handleStepTrendPrev : undefined}
          onStepNext={mode !== 'custom' ? handleStepTrendNext : undefined}
          onSwipePrev={mode !== 'custom' ? handleSwipeTrendPrev : undefined}
          onSwipeNext={mode !== 'custom' ? handleSwipeTrendNext : undefined}
          onResetLatest={canStepTrendNext ? () => setTrendOffset(0) : undefined}
          canStepNext={canStepTrendNext}
          stepUnitLabel={trendStepUnit}
          diffLabel={trendDiffLabel}
          invertDiffColor={trendDimension === 'expense'}
        />
      </div>

      <div className="tab-stagger-3 flex flex-col gap-1.5 pt-1">
        <div className="flex items-center justify-between px-1 select-none">
          <span className="text-xs font-semibold text-(--ink-secondary)">
            周期账单
          </span>
          <span className="font-mono text-[11px] text-(--ink-tertiary)">
            {filteredTxCount !== null && filteredTxCount !== periodTransactions.length
              ? `筛选 ${filteredTxCount} / ${periodTransactions.length} 笔`
              : `共 ${periodTransactions.length} 笔`}
          </span>
        </div>

        <TransactionGroup
          transactions={periodTransactions}
          categories={categories}
          accounts={accounts}
          onSelectTransaction={onSelectTransaction}
          onFilteredCountChange={setFilteredTxCount}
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
            title={liveInternalDrilldown?.category.name || '分类明细'}
            centerTitle={true}
            leftAction={<SubPageBackButton label="统计" />}
          />
        }
      >
        {liveInternalDrilldown && (
          <CategoryDetailSubPage
            data={liveInternalDrilldown}
            categories={categories}
            accounts={accounts}
            onSelectTransaction={onSelectTransaction}
          />
        )}
      </SubPageShell>
      <PaperDatePickerModal
        isOpen={isDatePickerOpen}
        onClose={() => setIsDatePickerOpen(false)}
        mode={datePickerMode}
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
