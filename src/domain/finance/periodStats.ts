import type { Transaction } from '../../types/transaction';
import type { Category } from '../../types/category';
import {
  buildOffsetMap,
  computeEffectiveExpenseAmount,
  filterTransactionsByIncludedAccounts,
} from './balanceCalculator';
export {
  computeAccountMonthlyBalanceTrends,
  computeNetWorthMonthlyTrends,
  type NetWorthTrendPoint,
} from './netWorthTrends';
import {
  computeAmortizedMonthlyAmount,
  computeAmortizedYearlyAmount,
  getAmortizeConfig,
  projectTransactionsForMonth,
  projectTransactionsForYear,
} from './amortization';
import { isPlannedTransaction } from './plannedTransaction';
import {
  dayjs,
  todayDate,
  getIsoWeekBounds,
  parseLocalDate,
  stepYearMonth,
  type ConfigType,
} from '../../utils/date';

export type PeriodMode = 'week' | 'month' | 'year' | 'custom';

export interface PeriodInfo {
  start: string;
  end: string;
  label: string;
  key: string;
}

export interface CategoryStatItem {
  categoryId: string;
  name: string;
  icon?: string;
  color: string;
  amount: number;
  percentage: number;
  dashLength: number;
  dashOffset: number;
  previousAmount?: number;
  momRate?: number | null;
  isNew?: boolean;
}

export interface TrendItem {
  key?: string;
  label: string;
  periodLabel?: string;
  amount: number;
  percentage: number;
  diffFromPrev?: number | null;
  income?: number;
  expense?: number;
  testId?: string;
}

export interface PeriodBalanceSummary {
  income: number;
  expense: number;
  netBalance: number;
  savingsRate: number;
  previousIncome: number;
  previousExpense: number;
  previousNetBalance: number;
  incomeMomRate: number | null;
  expenseMomRate: number | null;
  balanceMomRate: number | null;
}

const DONUT_CIRCUMFERENCE = 326.73;

export const STATS_CHART_PALETTE = [
  '#D1493B',
  '#2B6CB0',
  '#D98A1A',
  '#2E8B57',
  '#7C4DFF',
  '#0F8B8D',
  '#E06D3B',
  '#B83280',
  '#5C8D3E',
  '#64748B',
] as const;

export function getStatsChartColor(rankIndex: number): string {
  return STATS_CHART_PALETTE[rankIndex % STATS_CHART_PALETTE.length];
}

export function getWeekPeriod(targetDate: ConfigType): PeriodInfo {
  const { start: monday, end: sunday, weekNumber, weekYear } = getIsoWeekBounds(targetDate);
  const start = monday.format('YYYY-MM-DD');
  const end = sunday.format('YYYY-MM-DD');
  return {
    start,
    end,
    key: start,
    label: `${weekYear}年第${weekNumber}周 (${monday.format('MM.DD')}-${sunday.format('MM.DD')})`,
  };
}

export function getMonthPeriod(yearMonth: string): PeriodInfo {
  const base = dayjs(`${yearMonth}-01`, 'YYYY-MM-DD', true);
  return {
    start: base.startOf('month').format('YYYY-MM-DD'),
    end: base.endOf('month').format('YYYY-MM-DD'),
    key: yearMonth,
    label: `${base.year()}年${base.month() + 1}月`,
  };
}

export function getYearPeriod(year: string): PeriodInfo {
  return {
    start: `${year}-01-01`,
    end: `${year}-12-31`,
    key: year,
    label: `${year}年`,
  };
}

export function getCustomPeriod(startDate: string, endDate: string): PeriodInfo {
  const start = startDate <= endDate ? startDate : endDate;
  const end = startDate <= endDate ? endDate : startDate;
  return { start, end, key: `${start}_${end}`, label: `${start} ~ ${end}` };
}

export function filterTransactionsByPeriod(
  transactions: Transaction[],
  startDate: string,
  endDate: string
): Transaction[] {
  return transactions.filter(
    (t) => !isPlannedTransaction(t) && t.date >= startDate && t.date <= endDate
  );
}

export function getPreviousPeriodBounds(
  mode: PeriodMode,
  currentKey: string
): { key: string; start: string; end: string } {
  if (mode === 'month') {
    const p = getMonthPeriod(stepYearMonth(currentKey, -1));
    return { key: p.key, start: p.start, end: p.end };
  }
  if (mode === 'year') {
    const p = getYearPeriod((parseInt(currentKey, 10) - 1).toString());
    return { key: p.key, start: p.start, end: p.end };
  }
  if (mode === 'custom') {
    const [sStr = '', eStr = ''] = currentKey.split('_');
    const start = parseLocalDate(sStr || todayDate());
    const end = parseLocalDate(eStr || sStr || todayDate());
    const spanDays = Math.max(1, end.diff(start, 'day') + 1);
    const prevEnd = start.subtract(1, 'day');
    const prevStart = prevEnd.subtract(spanDays - 1, 'day');
    const prevStartStr = prevStart.format('YYYY-MM-DD');
    const prevEndStr = prevEnd.format('YYYY-MM-DD');
    return { key: `${prevStartStr}_${prevEndStr}`, start: prevStartStr, end: prevEndStr };
  }
  const prevWeek = getWeekPeriod(parseLocalDate(currentKey).subtract(1, 'week'));
  return { key: prevWeek.key, start: prevWeek.start, end: prevWeek.end };
}

function getScopedPostedTransactions(
  transactions: Transaction[],
  includedAccountIds?: Set<string>
): Transaction[] {
  return filterTransactionsByIncludedAccounts(transactions, includedAccountIds).filter(
    (t) => !isPlannedTransaction(t)
  );
}

function computeAmortizedOrDatedExpense(
  t: Transaction,
  offsetMap: Map<string, number>,
  mode: 'month' | 'year',
  key: string
): number {
  if (getAmortizeConfig(t)) {
    return mode === 'month'
      ? computeAmortizedMonthlyAmount(t, key, offsetMap)
      : computeAmortizedYearlyAmount(t, key, offsetMap);
  }
  return t.date.startsWith(key) ? computeEffectiveExpenseAmount(t, offsetMap) : 0;
}

function accumulateAmortizedCategoryExpenses(
  scopedAll: Transaction[],
  offsetMap: Map<string, number>,
  mode: 'month' | 'year',
  key: string
): { totals: Map<string, number>; totalAmount: number } {
  const totals = new Map<string, number>();
  let totalAmount = 0;
  for (const t of scopedAll) {
    if (t.type !== 'expense') continue;
    const amt = computeAmortizedOrDatedExpense(t, offsetMap, mode, key);
    if (amt > 0) {
      totalAmount += amt;
      totals.set(t.categoryId, (totals.get(t.categoryId) || 0) + amt);
    }
  }
  return { totals, totalAmount };
}

function selectDimensionAmount(
  dimension: 'expense' | 'income' | 'balance',
  income: number,
  expense: number
): number {
  if (dimension === 'income') return income;
  if (dimension === 'balance') return income - expense;
  return expense;
}

function computeFlowForDatePrefix(
  scopedTransactions: Transaction[],
  offsetMap: Map<string, number>,
  prefix: string,
  amortizeMode: 'month' | 'year' | null
): { income: number; expense: number } {
  let income = 0;
  let expense = 0;
  for (const t of scopedTransactions) {
    if (t.type === 'expense') {
      if (amortizeMode) {
        expense += computeAmortizedOrDatedExpense(t, offsetMap, amortizeMode, prefix);
      } else if (t.date.startsWith(prefix)) {
        expense += computeEffectiveExpenseAmount(t, offsetMap);
      }
    } else if (t.type === 'income' && !t.offsetTransactionId && t.date.startsWith(prefix)) {
      income += t.amount;
    }
  }
  return { income, expense };
}

function computeFlowForDateRange(
  scopedTransactions: Transaction[],
  offsetMap: Map<string, number>,
  start: string,
  end: string
): { income: number; expense: number } {
  let income = 0;
  let expense = 0;
  for (const t of scopedTransactions) {
    if (t.date < start || t.date > end) continue;
    if (t.type === 'expense') {
      expense += computeEffectiveExpenseAmount(t, offsetMap);
    } else if (t.type === 'income' && !t.offsetTransactionId) {
      income += t.amount;
    }
  }
  return { income, expense };
}

export interface PrecomputedPeriodContext {
  scopedAll: Transaction[];
  offsetMap: Map<string, number>;
}

export function computeCategoryDonutStats(
  transactions: Transaction[],
  categories: Category[],
  allTransactions?: Transaction[],
  isAmortizationEnabled: boolean = false,
  periodKey?: string,
  mode?: PeriodMode,
  txType: 'expense' | 'income' = 'expense',
  includedAccountIds?: Set<string>,
  precomputed?: PrecomputedPeriodContext
): {
  items: CategoryStatItem[];
  totalExpense: number;
  totalAmount: number;
  circumference: number;
} {
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const scopedCurrent = getScopedPostedTransactions(transactions, includedAccountIds);
  const scopedAll =
    precomputed?.scopedAll ?? getScopedPostedTransactions(allTransactions || transactions, includedAccountIds);
  const offsetMap = precomputed?.offsetMap ?? buildOffsetMap(scopedAll);
  const amortizeMode =
    isAmortizationEnabled && (mode === 'month' || mode === 'year') ? mode : null;

  let totalAmount = 0;
  let catTotals = new Map<string, number>();

  if (txType === 'expense' && amortizeMode && allTransactions && periodKey) {
    const res = accumulateAmortizedCategoryExpenses(scopedAll, offsetMap, amortizeMode, periodKey);
    catTotals = res.totals;
    totalAmount = res.totalAmount;
  } else {
    for (const t of scopedCurrent) {
      if (txType === 'expense' && t.type === 'expense') {
        const amt = computeEffectiveExpenseAmount(t, offsetMap);
        totalAmount += amt;
        catTotals.set(t.categoryId, (catTotals.get(t.categoryId) || 0) + amt);
      } else if (txType === 'income' && t.type === 'income' && !t.offsetTransactionId) {
        totalAmount += t.amount;
        catTotals.set(t.categoryId, (catTotals.get(t.categoryId) || 0) + t.amount);
      }
    }
  }

  let prevCatTotals = new Map<string, number>();
  if (allTransactions && periodKey && mode) {
    const prevBounds = getPreviousPeriodBounds(mode, periodKey);
    if (txType === 'expense' && amortizeMode) {
      prevCatTotals = accumulateAmortizedCategoryExpenses(
        scopedAll,
        offsetMap,
        amortizeMode,
        prevBounds.key
      ).totals;
    } else {
      for (const t of scopedAll) {
        if (t.date < prevBounds.start || t.date > prevBounds.end) continue;
        if (txType === 'expense' && t.type === 'expense') {
          const amt = computeEffectiveExpenseAmount(t, offsetMap);
          prevCatTotals.set(t.categoryId, (prevCatTotals.get(t.categoryId) || 0) + amt);
        } else if (txType === 'income' && t.type === 'income' && !t.offsetTransactionId) {
          prevCatTotals.set(t.categoryId, (prevCatTotals.get(t.categoryId) || 0) + t.amount);
        }
      }
    }
  }

  if (totalAmount === 0) {
    return { items: [], totalExpense: 0, totalAmount: 0, circumference: DONUT_CIRCUMFERENCE };
  }

  const sorted = Array.from(catTotals.entries())
    .map(([categoryId, amount]) => ({ categoryId, amount }))
    .sort((a, b) => b.amount - a.amount);

  let accumulatedOffset = 0;
  const items: CategoryStatItem[] = sorted.map((entry, idx) => {
    const cat = catMap.get(entry.categoryId);
    const dashLength = parseFloat(((entry.amount / totalAmount) * DONUT_CIRCUMFERENCE).toFixed(2));
    const dashOffset = parseFloat(accumulatedOffset.toFixed(2));
    accumulatedOffset += dashLength;
    const previousAmount = prevCatTotals.get(entry.categoryId) || 0;

    let momRate: number | null = null;
    let isNew = false;
    if (previousAmount === 0 && entry.amount > 0) {
      isNew = true;
    } else if (previousAmount > 0) {
      momRate = Math.round(((entry.amount - previousAmount) / previousAmount) * 1000) / 10;
    } else if (previousAmount === 0 && entry.amount === 0) {
      momRate = 0;
    }

    return {
      categoryId: entry.categoryId,
      name: cat?.name || '其他',
      icon: cat?.icon,
      color: getStatsChartColor(idx),
      amount: entry.amount,
      percentage: Math.round((entry.amount / totalAmount) * 100),
      dashLength,
      dashOffset,
      previousAmount,
      momRate,
      isNew,
    };
  });

  return { items, totalExpense: totalAmount, totalAmount, circumference: DONUT_CIRCUMFERENCE };
}

export function computeBalanceDonutStats(balanceSummary: PeriodBalanceSummary): {
  items: CategoryStatItem[];
  totalAmount: number;
  circumference: number;
} {
  const total = balanceSummary.income + balanceSummary.expense;
  if (total === 0) {
    return { items: [], totalAmount: 0, circumference: DONUT_CIRCUMFERENCE };
  }
  const incDash = parseFloat(((balanceSummary.income / total) * DONUT_CIRCUMFERENCE).toFixed(2));
  const expDash = parseFloat(((balanceSummary.expense / total) * DONUT_CIRCUMFERENCE).toFixed(2));
  const items: CategoryStatItem[] = [
    {
      categoryId: 'balance_inc',
      name: '总收入',
      color: 'var(--color-income)',
      amount: balanceSummary.income,
      percentage: Math.round((balanceSummary.income / total) * 100),
      dashLength: incDash,
      dashOffset: 0,
      previousAmount: balanceSummary.previousIncome,
      momRate: balanceSummary.incomeMomRate,
    },
    {
      categoryId: 'balance_exp',
      name: '净支出',
      color: 'var(--color-expense)',
      amount: balanceSummary.expense,
      percentage: Math.round((balanceSummary.expense / total) * 100),
      dashLength: expDash,
      dashOffset: incDash,
      previousAmount: balanceSummary.previousExpense,
      momRate: balanceSummary.expenseMomRate,
    },
  ];
  return { items, totalAmount: balanceSummary.netBalance, circumference: DONUT_CIRCUMFERENCE };
}

export function computePeriodTrends(
  allTransactions: Transaction[],
  mode: PeriodMode,
  currentKey: string,
  count: number = mode === 'year' ? 5 : 6,
  isAmortizationEnabled: boolean = false,
  dimension: 'expense' | 'income' | 'balance' = 'expense',
  includedAccountIds?: Set<string>,
  precomputed?: PrecomputedPeriodContext
): TrendItem[] {
  const scopedTransactions =
    precomputed?.scopedAll ?? getScopedPostedTransactions(allTransactions, includedAccountIds);
  const offsetMap = precomputed?.offsetMap ?? buildOffsetMap(scopedTransactions);

  interface TrendBucket {
    key: string;
    label: string;
    periodLabel: string;
    start?: string;
    end?: string;
    income: number;
    expense: number;
  }

  const buckets: TrendBucket[] = [];

  if (mode === 'month') {
    for (let i = count; i >= 0; i--) {
      const ym = stepYearMonth(currentKey, -i);
      const parsed = dayjs(`${ym}-01`, 'YYYY-MM-DD', true);
      const monthNum = parsed.month() + 1;
      buckets.push({
        key: ym,
        label: `${monthNum}月`,
        periodLabel: `${parsed.year()}年${monthNum}月`,
        income: 0,
        expense: 0,
      });
    }
  } else if (mode === 'year') {
    const curY = parseInt(currentKey, 10);
    for (let i = count; i >= 0; i--) {
      const y = (curY - i).toString();
      buckets.push({ key: y, label: `${y}年`, periodLabel: `${y}年`, income: 0, expense: 0 });
    }
  } else if (mode === 'custom') {
    const [sStr = '', eStr = ''] = currentKey.split('_');
    const start = parseLocalDate(sStr || todayDate());
    const end = parseLocalDate(eStr || sStr || todayDate());
    const spanDays = Math.max(1, end.diff(start, 'day') + 1);

    if (spanDays <= 14) {
      for (let i = 0; i < spanDays; i++) {
        const d = start.add(i, 'day');
        const dStr = d.format('YYYY-MM-DD');
        buckets.push({
          key: dStr,
          label: `${d.month() + 1}.${d.date()}`,
          periodLabel: `${d.year()}年${d.month() + 1}月${d.date()}日`,
          start: dStr,
          end: dStr,
          income: 0,
          expense: 0,
        });
      }
    } else {
      const sliceCount = Math.min(count, spanDays);
      const sliceDays = Math.ceil(spanDays / sliceCount);
      for (let i = 0; i < sliceCount; i++) {
        const sliceStart = start.add(i * sliceDays, 'day');
        if (sliceStart.isAfter(end)) break;
        let sliceEnd = sliceStart.add(sliceDays - 1, 'day');
        if (sliceEnd.isAfter(end)) sliceEnd = end;
        const sliceStartStr = sliceStart.format('YYYY-MM-DD');
        const sliceEndStr = sliceEnd.format('YYYY-MM-DD');
        const shortLabel = `${sliceStart.month() + 1}.${sliceStart.date()}`;
        const endShortLabel = `${sliceEnd.month() + 1}.${sliceEnd.date()}`;
        buckets.push({
          key: `${sliceStartStr}_${sliceEndStr}`,
          label: shortLabel,
          periodLabel: shortLabel === endShortLabel ? shortLabel : `${shortLabel}–${endShortLabel}`,
          start: sliceStartStr,
          end: sliceEndStr,
          income: 0,
          expense: 0,
        });
      }
    }
  } else {
    const curDate = parseLocalDate(currentKey);
    for (let i = count; i >= 0; i--) {
      const week = getWeekPeriod(curDate.subtract(i, 'week'));
      const weekStart = parseLocalDate(week.start);
      const weekEnd = parseLocalDate(week.end);
      const startShort = `${weekStart.month() + 1}.${weekStart.date()}`;
      const endShort = `${weekEnd.month() + 1}.${weekEnd.date()}`;
      buckets.push({
        key: week.start,
        label: startShort,
        periodLabel: `${startShort}–${endShort}`,
        start: week.start,
        end: week.end,
        income: 0,
        expense: 0,
      });
    }
  }

  if (mode === 'month' || mode === 'year') {
    const prefixLen = mode === 'month' ? 7 : 4;
    const keyToIdx = new Map<string, number>();
    for (let i = 0; i < buckets.length; i++) {
      keyToIdx.set(buckets[i].key, i);
    }
    for (const t of scopedTransactions) {
      if (t.type === 'expense') {
        if (isAmortizationEnabled && getAmortizeConfig(t)) {
          for (let i = 0; i < buckets.length; i++) {
            buckets[i].expense +=
              mode === 'month'
                ? computeAmortizedMonthlyAmount(t, buckets[i].key, offsetMap)
                : computeAmortizedYearlyAmount(t, buckets[i].key, offsetMap);
          }
        } else {
          const idx = keyToIdx.get(t.date.slice(0, prefixLen));
          if (idx !== undefined) {
            buckets[idx].expense += computeEffectiveExpenseAmount(t, offsetMap);
          }
        }
      } else if (t.type === 'income' && !t.offsetTransactionId) {
        const idx = keyToIdx.get(t.date.slice(0, prefixLen));
        if (idx !== undefined) {
          buckets[idx].income += t.amount;
        }
      }
    }
  } else if (buckets.length > 0) {
    const minStart = buckets[0].start!;
    const maxEnd = buckets[buckets.length - 1].end!;
    for (const t of scopedTransactions) {
      if (t.date < minStart || t.date > maxEnd) continue;
      let lo = 0;
      let hi = buckets.length - 1;
      let matchIdx = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >>> 1;
        const b = buckets[mid];
        if (t.date < b.start!) {
          hi = mid - 1;
        } else if (t.date > b.end!) {
          lo = mid + 1;
        } else {
          matchIdx = mid;
          break;
        }
      }
      if (matchIdx < 0) continue;
      if (t.type === 'expense') {
        buckets[matchIdx].expense += computeEffectiveExpenseAmount(t, offsetMap);
      } else if (t.type === 'income' && !t.offsetTransactionId) {
        buckets[matchIdx].income += t.amount;
      }
    }
  }

  const rawTrends: TrendItem[] = buckets.map((b) => ({
    key: b.key,
    label: b.label,
    periodLabel: b.periodLabel,
    amount: selectDimensionAmount(dimension, b.income, b.expense),
    percentage: 0,
    income: b.income,
    expense: b.expense,
  }));

  const hasBaseline = mode !== 'custom' && rawTrends.length > 1;
  const visibleTrends = hasBaseline ? rawTrends.slice(1) : rawTrends;
  const trends = visibleTrends.map((t, idx) => {
    let diffFromPrev: number | null = null;
    if (hasBaseline) {
      diffFromPrev = t.amount - rawTrends[idx].amount;
    } else if (idx > 0 && visibleTrends[idx - 1]) {
      diffFromPrev = t.amount - visibleTrends[idx - 1].amount;
    }
    return { ...t, diffFromPrev };
  });

  const maxAbsAmount = Math.max(...trends.map((t) => Math.abs(t.amount)), 1);
  for (const t of trends) {
    t.percentage = Math.round((t.amount / maxAbsAmount) * 100);
  }
  return trends;
}

export function computePeriodBalanceSummary(
  transactions: Transaction[],
  allTransactions: Transaction[],
  periodInfo: PeriodInfo,
  mode: PeriodMode,
  isAmortizationEnabled: boolean = false,
  includedAccountIds?: Set<string>,
  precomputed?: PrecomputedPeriodContext
): PeriodBalanceSummary {
  const scopedCurrent = getScopedPostedTransactions(transactions, includedAccountIds);
  const scopedAll =
    precomputed?.scopedAll ?? getScopedPostedTransactions(allTransactions, includedAccountIds);
  const offsetMap = precomputed?.offsetMap ?? buildOffsetMap(scopedAll);
  const amortizeMode =
    isAmortizationEnabled && (mode === 'month' || mode === 'year') ? mode : null;

  let income = 0;
  let expense = 0;
  for (const t of scopedCurrent) {
    if (t.type === 'income' && !t.offsetTransactionId) {
      income += t.amount;
    } else if (!amortizeMode && t.type === 'expense') {
      expense += computeEffectiveExpenseAmount(t, offsetMap);
    }
  }
  if (amortizeMode) {
    for (const t of scopedAll) {
      if (t.type === 'expense') {
        expense += computeAmortizedOrDatedExpense(t, offsetMap, amortizeMode, periodInfo.key);
      }
    }
  }

  const netBalance = income - expense;
  const savingsRate = income > 0 ? Math.max(0, Math.round((netBalance / income) * 100)) : 0;

  const prevBounds = getPreviousPeriodBounds(mode, periodInfo.key);
  const prevFlow = amortizeMode
    ? computeFlowForDatePrefix(scopedAll, offsetMap, prevBounds.key, amortizeMode)
    : computeFlowForDateRange(scopedAll, offsetMap, prevBounds.start, prevBounds.end);
  const prevNetBalance = prevFlow.income - prevFlow.expense;

  const calcRate = (cur: number, prev: number): number | null => {
    if (prev === 0 && cur > 0) return null;
    if (prev === 0 && cur === 0) return 0;
    return Math.round(((cur - prev) / Math.abs(prev)) * 1000) / 10;
  };

  return {
    income,
    expense,
    netBalance,
    savingsRate,
    previousIncome: prevFlow.income,
    previousExpense: prevFlow.expense,
    previousNetBalance: prevNetBalance,
    incomeMomRate: calcRate(income, prevFlow.income),
    expenseMomRate: calcRate(expense, prevFlow.expense),
    balanceMomRate: calcRate(netBalance, prevNetBalance),
  };
}

export interface CategoryDrilldownSnapshotInput {
  category: Category;
  periodStart: string;
  periodEnd: string;
  periodKey?: string;
  mode: PeriodMode;
  txType?: 'expense' | 'income';
  allTransactions: Transaction[];
  categories: Category[];
  includedAccountIds?: Set<string>;
  isAmortizationEnabled: boolean;
}

export interface CategoryDrilldownSnapshot {
  category: Category;
  transactions: Transaction[];
  totalExpense: number;
  categoryPercentage: number;
  previousAmount?: number;
  momRate?: number | null;
  isNew?: boolean;
}

export function computeCategoryDrilldownSnapshot(
  input: CategoryDrilldownSnapshotInput
): CategoryDrilldownSnapshot {
  const {
    category,
    periodStart,
    periodEnd,
    mode,
    allTransactions,
    categories,
    includedAccountIds,
    isAmortizationEnabled,
  } = input;

  const activeTxType: 'expense' | 'income' =
    input.txType ?? (category.type === 'income' ? 'income' : 'expense');
  const drillPeriodKey = input.periodKey ?? periodStart.slice(0, 7);
  const scopedAll = getScopedPostedTransactions(allTransactions, includedAccountIds);

  let periodTxs: Transaction[];
  if (mode === 'month' && isAmortizationEnabled) {
    periodTxs = projectTransactionsForMonth(scopedAll, drillPeriodKey);
  } else if (mode === 'year' && isAmortizationEnabled) {
    periodTxs = projectTransactionsForYear(scopedAll, drillPeriodKey);
  } else {
    periodTxs = filterTransactionsByPeriod(scopedAll, periodStart, periodEnd);
  }

  const latestCat = categories.find((c) => c.id === category.id) ?? category;
  const statsRes = computeCategoryDonutStats(
    periodTxs,
    categories,
    allTransactions,
    isAmortizationEnabled,
    drillPeriodKey,
    mode,
    activeTxType,
    includedAccountIds
  );
  const statItem = statsRes.items.find((d) => d.categoryId === category.id);
  const catTxs = periodTxs.filter(
    (tx) =>
      tx.categoryId === category.id &&
      tx.type === activeTxType &&
      (activeTxType === 'expense' || !tx.offsetTransactionId)
  );

  return {
    category: latestCat,
    transactions: catTxs,
    totalExpense: statItem ? statItem.amount : 0,
    categoryPercentage: statItem ? statItem.percentage : 0,
    previousAmount: statItem?.previousAmount,
    momRate: statItem?.momRate,
    isNew: statItem?.isNew,
  };
}
