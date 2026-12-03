import type { Transaction } from '../../types/transaction';
import type { Category } from '../../types/category';
import type { Account } from '../../types/account';
import {
  buildOffsetMap,
  computeEffectiveExpenseAmount,
  filterTransactionsByIncludedAccounts,
  getIncludedNetWorthAccountIds,
} from './balanceCalculator';
import {
  computeAmortizedMonthlyAmount,
  computeAmortizedYearlyAmount,
  getAmortizeConfig,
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
  start: string; // YYYY-MM-DD
  end: string;   // YYYY-MM-DD
  label: string; // 显示文案
  key: string;   // 用于状态索引
}

export interface CategoryStatItem {
  categoryId: string;
  name: string;
  icon?: string;
  color: string;
  amount: number;       // 单位：分
  percentage: number;   // 0 ~ 100 整数
  dashLength: number;   // 用于 SVG dasharray
  dashOffset: number;   // 用于 SVG dashoffset
  previousAmount?: number;     // 上期金额 (单位：分)
  momRate?: number | null;     // 环比增长率 (如 15.2 表示 +15.2%, -8.4 表示 -8.4%, null 表示新增或无法比对)
  isNew?: boolean;             // 上期为 0 本期新增
}

export interface TrendItem {
  key?: string;
  label: string;
  periodLabel?: string;
  amount: number; // 单位：分
  percentage: number; // 0 ~ 100 (相对于这几期中的最大绝对值)
  diffFromPrev?: number | null;
  income?: number;
  expense?: number;
  testId?: string;
}

export interface NetWorthTrendPoint {
  yearMonth: string;
  label: string;
  accountsBalance: number;
  loanNetBalance: number;
  amount: number;
  diffFromPrev: number | null;
}

export interface PeriodBalanceSummary {
  income: number;              // 本期总收入 (分)
  expense: number;             // 本期净支出 (分)
  netBalance: number;          // 本期净结余 (分) = income - expense
  savingsRate: number;         // 结余率 / 储蓄率 (0 ~ 100 整数)
  previousIncome: number;      // 上期总收入 (分)
  previousExpense: number;     // 上期净支出 (分)
  previousNetBalance: number;  // 上期净结余 (分)
  incomeMomRate: number | null;
  expenseMomRate: number | null;
  balanceMomRate: number | null;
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
  const start = base.startOf('month').format('YYYY-MM-DD');
  const end = base.endOf('month').format('YYYY-MM-DD');

  return {
    start,
    end,
    key: yearMonth,
    label: `${base.year()}年${base.month() + 1}月`,
  };
}

/**
 * 获取某年份的起始与结束
 */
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
  return {
    start,
    end,
    key: `${start}_${end}`,
    label: `${start} ~ ${end}`,
  };
}

/**
 * 过滤指定起止日期内的流水
 */
export function filterTransactionsByPeriod(
  transactions: Transaction[],
  startDate: string,
  endDate: string
): Transaction[] {
  return transactions.filter(
    (t) => !isPlannedTransaction(t) && t.date >= startDate && t.date <= endDate
  );
}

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

export function getPreviousPeriodBounds(
  mode: PeriodMode,
  currentKey: string
): { key: string; start: string; end: string } {
  if (mode === 'month') {
    const prevKey = stepYearMonth(currentKey, -1);
    const p = getMonthPeriod(prevKey);
    return { key: prevKey, start: p.start, end: p.end };
  }
  if (mode === 'year') {
    const prevKey = (parseInt(currentKey, 10) - 1).toString();
    const p = getYearPeriod(prevKey);
    return { key: prevKey, start: p.start, end: p.end };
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
    return {
      key: `${prevStartStr}_${prevEndStr}`,
      start: prevStartStr,
      end: prevEndStr,
    };
  }
  const curStart = parseLocalDate(currentKey);
  const prevWeek = getWeekPeriod(curStart.subtract(1, 'week'));
  return { key: prevWeek.key, start: prevWeek.start, end: prevWeek.end };
}

export function computeCategoryDonutStats(
  transactions: Transaction[],
  categories: Category[],
  allTransactions?: Transaction[],
  isAmortizationEnabled: boolean = false,
  periodKey?: string,
  mode?: PeriodMode,
  txType: 'expense' | 'income' = 'expense',
  includedAccountIds?: Set<string>
): {
  items: CategoryStatItem[];
  totalExpense: number;
  totalAmount: number;
  circumference: number;
} {
  const CIRCUMFERENCE = 326.73;
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const scopedCurrent = filterTransactionsByIncludedAccounts(transactions, includedAccountIds).filter(
    (t) => !isPlannedTransaction(t)
  );
  const scopedAll = filterTransactionsByIncludedAccounts(
    allTransactions || transactions,
    includedAccountIds
  ).filter((t) => !isPlannedTransaction(t));
  const offsetMap = buildOffsetMap(scopedAll);

  let totalAmount = 0;
  const catTotals = new Map<string, number>();

  if (txType === 'expense') {
    if (isAmortizationEnabled && allTransactions && mode === 'month' && periodKey) {
      for (const t of scopedAll) {
        if (t.type === 'expense') {
          let amt = 0;
          if (getAmortizeConfig(t)) {
            amt = computeAmortizedMonthlyAmount(t, periodKey, offsetMap);
          } else if (t.date.startsWith(periodKey)) {
            amt = computeEffectiveExpenseAmount(t, offsetMap);
          }
          if (amt > 0) {
            totalAmount += amt;
            catTotals.set(t.categoryId, (catTotals.get(t.categoryId) || 0) + amt);
          }
        }
      }
    } else if (isAmortizationEnabled && allTransactions && mode === 'year' && periodKey) {
      for (const t of scopedAll) {
        if (t.type === 'expense') {
          let amt = 0;
          if (getAmortizeConfig(t)) {
            amt = computeAmortizedYearlyAmount(t, periodKey, offsetMap);
          } else if (t.date.startsWith(periodKey)) {
            amt = computeEffectiveExpenseAmount(t, offsetMap);
          }
          if (amt > 0) {
            totalAmount += amt;
            catTotals.set(t.categoryId, (catTotals.get(t.categoryId) || 0) + amt);
          }
        }
      }
    } else {
      for (const t of scopedCurrent) {
        if (t.type === 'expense') {
          const effective = computeEffectiveExpenseAmount(t, offsetMap);
          totalAmount += effective;
          catTotals.set(t.categoryId, (catTotals.get(t.categoryId) || 0) + effective);
        }
      }
    }
  } else {
    // txType === 'income': strictly exclude offset reimbursements
    for (const t of scopedCurrent) {
      if (t.type === 'income' && !t.offsetTransactionId) {
        totalAmount += t.amount;
        catTotals.set(t.categoryId, (catTotals.get(t.categoryId) || 0) + t.amount);
      }
    }
  }

  // Calculate previous period category totals if allTransactions and periodKey are available
  const prevCatTotals = new Map<string, number>();
  if (allTransactions && periodKey && mode) {
    const prevBounds = getPreviousPeriodBounds(mode, periodKey);
    if (txType === 'expense') {
      if (isAmortizationEnabled && mode === 'month') {
        for (const t of scopedAll) {
          if (t.type === 'expense') {
            let amt = 0;
            if (getAmortizeConfig(t)) {
              amt = computeAmortizedMonthlyAmount(t, prevBounds.key, offsetMap);
            } else if (t.date.startsWith(prevBounds.key)) {
              amt = computeEffectiveExpenseAmount(t, offsetMap);
            }
            if (amt > 0) {
              prevCatTotals.set(t.categoryId, (prevCatTotals.get(t.categoryId) || 0) + amt);
            }
          }
        }
      } else if (isAmortizationEnabled && mode === 'year') {
        for (const t of scopedAll) {
          if (t.type === 'expense') {
            let amt = 0;
            if (getAmortizeConfig(t)) {
              amt = computeAmortizedYearlyAmount(t, prevBounds.key, offsetMap);
            } else if (t.date.startsWith(prevBounds.key)) {
              amt = computeEffectiveExpenseAmount(t, offsetMap);
            }
            if (amt > 0) {
              prevCatTotals.set(t.categoryId, (prevCatTotals.get(t.categoryId) || 0) + amt);
            }
          }
        }
      } else {
        for (const t of scopedAll) {
          if (t.type === 'expense' && t.date >= prevBounds.start && t.date <= prevBounds.end) {
            const effective = computeEffectiveExpenseAmount(t, offsetMap);
            prevCatTotals.set(t.categoryId, (prevCatTotals.get(t.categoryId) || 0) + effective);
          }
        }
      }
    } else {
      // Income previous period
      for (const t of scopedAll) {
        if (t.type === 'income' && !t.offsetTransactionId) {
          if (t.date >= prevBounds.start && t.date <= prevBounds.end) {
            prevCatTotals.set(t.categoryId, (prevCatTotals.get(t.categoryId) || 0) + t.amount);
          }
        }
      }
    }
  }

  if (totalAmount === 0) {
    return { items: [], totalExpense: 0, totalAmount: 0, circumference: CIRCUMFERENCE };
  }

  const sorted = Array.from(catTotals.entries())
    .map(([categoryId, amount]) => ({ categoryId, amount }))
    .sort((a, b) => b.amount - a.amount);

  let accumulatedOffset = 0;
  const items: CategoryStatItem[] = [];

  for (const [idx, entry] of sorted.entries()) {
    const cat = catMap.get(entry.categoryId);
    const percentage = Math.round((entry.amount / totalAmount) * 100);
    const fraction = entry.amount / totalAmount;
    const dashLength = parseFloat((fraction * CIRCUMFERENCE).toFixed(2));
    const previousAmount = prevCatTotals.get(entry.categoryId) || 0;

    let momRate: number | null = null;
    let isNew = false;
    if (previousAmount === 0 && entry.amount > 0) {
      isNew = true;
    } else if (previousAmount > 0) {
      const rate = ((entry.amount - previousAmount) / previousAmount) * 100;
      momRate = Math.round(rate * 10) / 10;
    } else if (previousAmount === 0 && entry.amount === 0) {
      momRate = 0;
    }

    items.push({
      categoryId: entry.categoryId,
      name: cat?.name || '其他',
      icon: cat?.icon,
      color: getStatsChartColor(idx),
      amount: entry.amount,
      percentage,
      dashLength,
      dashOffset: parseFloat(accumulatedOffset.toFixed(2)),
      previousAmount,
      momRate,
      isNew,
    });

    accumulatedOffset += dashLength;
  }

  return { items, totalExpense: totalAmount, totalAmount, circumference: CIRCUMFERENCE };
}

export function computeBalanceDonutStats(balanceSummary: PeriodBalanceSummary): {
  items: CategoryStatItem[];
  totalAmount: number;
  circumference: number;
} {
  const CIRCUMFERENCE = 326.73;
  const total = balanceSummary.income + balanceSummary.expense;
  if (total === 0) {
    return { items: [], totalAmount: 0, circumference: CIRCUMFERENCE };
  }
  const expDash = parseFloat(((balanceSummary.expense / total) * CIRCUMFERENCE).toFixed(2));
  const incDash = parseFloat(((balanceSummary.income / total) * CIRCUMFERENCE).toFixed(2));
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
  return { items, totalAmount: balanceSummary.netBalance, circumference: CIRCUMFERENCE };
}

/**
 * 计算近期趋势柱状条数据 (近 6 个周期)
 */
export function computePeriodTrends(
  allTransactions: Transaction[],
  mode: PeriodMode,
  currentKey: string,
  count: number = mode === 'year' ? 5 : 6,
  isAmortizationEnabled: boolean = false,
  dimension: 'expense' | 'income' | 'balance' = 'expense',
  includedAccountIds?: Set<string>
): TrendItem[] {
  const scopedTransactions = filterTransactionsByIncludedAccounts(
    allTransactions,
    includedAccountIds
  ).filter((t) => !isPlannedTransaction(t));
  const rawTrends: TrendItem[] = [];
  const offsetMap = buildOffsetMap(scopedTransactions);

  if (mode === 'month') {
    for (let i = count; i >= 0; i--) {
      const ym = stepYearMonth(currentKey, -i);
      const parsed = dayjs(`${ym}-01`, 'YYYY-MM-DD', true);
      const monthNum = parsed.month() + 1;
      let expense = 0;
      let income = 0;
      for (const t of scopedTransactions) {
        if (t.type === 'expense') {
          if (isAmortizationEnabled && getAmortizeConfig(t)) {
            expense += computeAmortizedMonthlyAmount(t, ym, offsetMap);
          } else if (t.date.startsWith(ym)) {
            expense += computeEffectiveExpenseAmount(t, offsetMap);
          }
        } else if (t.type === 'income' && !t.offsetTransactionId && t.date.startsWith(ym)) {
          income += t.amount;
        }
      }

      let amount = expense;
      if (dimension === 'income') amount = income;
      else if (dimension === 'balance') amount = income - expense;

      rawTrends.push({
        key: ym,
        label: `${monthNum}月`,
        periodLabel: `${parsed.year()}年${monthNum}月`,
        amount,
        percentage: 0,
        income,
        expense,
      });
    }
  } else if (mode === 'year') {
    const curY = parseInt(currentKey, 10);
    for (let i = count; i >= 0; i--) {
      const y = (curY - i).toString();
      let expense = 0;
      let income = 0;
      for (const t of scopedTransactions) {
        if (t.type === 'expense') {
          if (isAmortizationEnabled && getAmortizeConfig(t)) {
            expense += computeAmortizedYearlyAmount(t, y, offsetMap);
          } else if (t.date.startsWith(y)) {
            expense += computeEffectiveExpenseAmount(t, offsetMap);
          }
        } else if (t.type === 'income' && !t.offsetTransactionId && t.date.startsWith(y)) {
          income += t.amount;
        }
      }

      let amount = expense;
      if (dimension === 'income') amount = income;
      else if (dimension === 'balance') amount = income - expense;

      rawTrends.push({
        key: y,
        label: `${y}年`,
        periodLabel: `${y}年`,
        amount,
        percentage: 0,
        income,
        expense,
      });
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
        let expense = 0;
        let income = 0;
        for (const t of scopedTransactions) {
          if (t.date === dStr) {
            if (t.type === 'expense') {
              expense += computeEffectiveExpenseAmount(t, offsetMap);
            } else if (t.type === 'income' && !t.offsetTransactionId) {
              income += t.amount;
            }
          }
        }
        let amount = expense;
        if (dimension === 'income') amount = income;
        else if (dimension === 'balance') amount = income - expense;
        const shortLabel = `${d.month() + 1}.${d.date()}`;
        rawTrends.push({
          key: dStr,
          label: shortLabel,
          periodLabel: `${d.year()}年${d.month() + 1}月${d.date()}日`,
          amount,
          percentage: 0,
          income,
          expense,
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

        let expense = 0;
        let income = 0;
        for (const t of scopedTransactions) {
          if (t.date >= sliceStartStr && t.date <= sliceEndStr) {
            if (t.type === 'expense') {
              expense += computeEffectiveExpenseAmount(t, offsetMap);
            } else if (t.type === 'income' && !t.offsetTransactionId) {
              income += t.amount;
            }
          }
        }
        let amount = expense;
        if (dimension === 'income') amount = income;
        else if (dimension === 'balance') amount = income - expense;
        const shortLabel = `${sliceStart.month() + 1}.${sliceStart.date()}`;
        const endShortLabel = `${sliceEnd.month() + 1}.${sliceEnd.date()}`;
        rawTrends.push({
          key: `${sliceStartStr}_${sliceEndStr}`,
          label: shortLabel,
          periodLabel: shortLabel === endShortLabel ? shortLabel : `${shortLabel}–${endShortLabel}`,
          amount,
          percentage: 0,
          income,
          expense,
        });
      }
    }
  } else {
    const curDate = parseLocalDate(currentKey);
    for (let i = count; i >= 0; i--) {
      const week = getWeekPeriod(curDate.subtract(i, 'week'));

      let expense = 0;
      let income = 0;
      for (const t of scopedTransactions) {
        if (t.date >= week.start && t.date <= week.end) {
          if (t.type === 'expense') {
            expense += computeEffectiveExpenseAmount(t, offsetMap);
          } else if (t.type === 'income' && !t.offsetTransactionId) {
            income += t.amount;
          }
        }
      }

      let amount = expense;
      if (dimension === 'income') amount = income;
      else if (dimension === 'balance') amount = income - expense;

      const weekStart = parseLocalDate(week.start);
      const weekEnd = parseLocalDate(week.end);
      const startShort = `${weekStart.month() + 1}.${weekStart.date()}`;
      const endShort = `${weekEnd.month() + 1}.${weekEnd.date()}`;
      rawTrends.push({
        key: week.start,
        label: startShort,
        periodLabel: `${startShort}–${endShort}`,
        amount,
        percentage: 0,
        income,
        expense,
      });
    }
  }

  const hasBaseline = mode !== 'custom' && rawTrends.length > 1;
  const visibleTrends = hasBaseline ? rawTrends.slice(1) : rawTrends;
  const trends = visibleTrends.map((t, idx) => {
    let diffFromPrev: number | null = null;
    if (hasBaseline) {
      diffFromPrev = t.amount - rawTrends[idx].amount;
    } else if (idx > 0 && visibleTrends[idx - 1]) {
      diffFromPrev = t.amount - visibleTrends[idx - 1].amount;
    }
    return {
      ...t,
      diffFromPrev,
    };
  });

  const maxAbsAmount = Math.max(...trends.map((t) => Math.abs(t.amount)), 1);
  for (const t of trends) {
    t.percentage = Math.round((t.amount / maxAbsAmount) * 100);
  }

  return trends;
}

/**
 * 计算周期收支结构与结余总括 (含上期环比)
 */
export function computePeriodBalanceSummary(
  transactions: Transaction[],
  allTransactions: Transaction[],
  periodInfo: PeriodInfo,
  mode: PeriodMode,
  isAmortizationEnabled: boolean = false,
  includedAccountIds?: Set<string>
): PeriodBalanceSummary {
  const scopedCurrent = filterTransactionsByIncludedAccounts(transactions, includedAccountIds).filter(
    (t) => !isPlannedTransaction(t)
  );
  const scopedAll = filterTransactionsByIncludedAccounts(allTransactions, includedAccountIds).filter(
    (t) => !isPlannedTransaction(t)
  );
  const offsetMap = buildOffsetMap(scopedAll);

  let income = 0;
  for (const t of scopedCurrent) {
    if (t.type === 'income' && !t.offsetTransactionId) {
      income += t.amount;
    }
  }

  let expense = 0;
  if (isAmortizationEnabled && mode === 'month') {
    for (const t of scopedAll) {
      if (t.type === 'expense') {
        if (getAmortizeConfig(t)) {
          expense += computeAmortizedMonthlyAmount(t, periodInfo.key, offsetMap);
        } else if (t.date.startsWith(periodInfo.key)) {
          expense += computeEffectiveExpenseAmount(t, offsetMap);
        }
      }
    }
  } else if (isAmortizationEnabled && mode === 'year') {
    for (const t of scopedAll) {
      if (t.type === 'expense') {
        if (getAmortizeConfig(t)) {
          expense += computeAmortizedYearlyAmount(t, periodInfo.key, offsetMap);
        } else if (t.date.startsWith(periodInfo.key)) {
          expense += computeEffectiveExpenseAmount(t, offsetMap);
        }
      }
    }
  } else {
    for (const t of scopedCurrent) {
      if (t.type === 'expense') {
        expense += computeEffectiveExpenseAmount(t, offsetMap);
      }
    }
  }

  const netBalance = income - expense;
  const savingsRate = income > 0 ? Math.max(0, Math.round((netBalance / income) * 100)) : 0;

  // Previous period calculations
  const prevBounds = getPreviousPeriodBounds(mode, periodInfo.key);
  let prevIncome = 0;
  let prevExpense = 0;

  if (isAmortizationEnabled && mode === 'month') {
    for (const t of scopedAll) {
      if (t.type === 'income' && !t.offsetTransactionId && t.date.startsWith(prevBounds.key)) {
        prevIncome += t.amount;
      } else if (t.type === 'expense') {
        if (getAmortizeConfig(t)) {
          prevExpense += computeAmortizedMonthlyAmount(t, prevBounds.key, offsetMap);
        } else if (t.date.startsWith(prevBounds.key)) {
          prevExpense += computeEffectiveExpenseAmount(t, offsetMap);
        }
      }
    }
  } else if (isAmortizationEnabled && mode === 'year') {
    for (const t of scopedAll) {
      if (t.type === 'income' && !t.offsetTransactionId && t.date.startsWith(prevBounds.key)) {
        prevIncome += t.amount;
      } else if (t.type === 'expense') {
        if (getAmortizeConfig(t)) {
          prevExpense += computeAmortizedYearlyAmount(t, prevBounds.key, offsetMap);
        } else if (t.date.startsWith(prevBounds.key)) {
          prevExpense += computeEffectiveExpenseAmount(t, offsetMap);
        }
      }
    }
  } else {
    for (const t of scopedAll) {
      if (t.date >= prevBounds.start && t.date <= prevBounds.end) {
        if (t.type === 'income' && !t.offsetTransactionId) {
          prevIncome += t.amount;
        } else if (t.type === 'expense') {
          prevExpense += computeEffectiveExpenseAmount(t, offsetMap);
        }
      }
    }
  }

  const prevNetBalance = prevIncome - prevExpense;

  const calcRate = (cur: number, prev: number): number | null => {
    if (prev === 0 && cur > 0) return null; // new / baseline 0
    if (prev === 0 && cur === 0) return 0;
    const r = ((cur - prev) / Math.abs(prev)) * 100;
    return Math.round(r * 10) / 10;
  };

  return {
    income,
    expense,
    netBalance,
    savingsRate,
    previousIncome: prevIncome,
    previousExpense: prevExpense,
    previousNetBalance: prevNetBalance,
    incomeMomRate: calcRate(income, prevIncome),
    expenseMomRate: calcRate(expense, prevExpense),
    balanceMomRate: calcRate(netBalance, prevNetBalance),
  };
}

/**
 * 计算单个账户在近 N 个月份月末的资产结余走势
 */
export function computeAccountMonthlyBalanceTrends(
  account: Account,
  allTransactions: Transaction[],
  targetEndMonth: string,
  count: number = 6
): TrendItem[] {
  const rawTrends: TrendItem[] = [];

  const computeTxDelta = (tx: Transaction): number => {
    let delta = 0;
    if (tx.accountId === account.id) {
      if (tx.type === 'expense') delta -= tx.amount;
      else if (tx.type === 'income') delta += tx.amount;
      else if (tx.type === 'transfer') delta -= tx.amount;
      else if (tx.type === 'reconcile' && tx.reconcileDiff !== undefined) delta += tx.reconcileDiff;
      else if (tx.type === 'loan') {
        if (tx.loanDirection === 'lend' && tx.loanRole === 'origin') delta -= tx.amount;
        else if (tx.loanDirection === 'borrow' && tx.loanRole === 'origin') delta += tx.amount;
        else if (tx.loanDirection === 'lend' && tx.loanRole === 'repayment') delta += tx.amount;
        else if (tx.loanDirection === 'borrow' && tx.loanRole === 'repayment') delta -= tx.amount;
      }
    }
    if (tx.toAccountId === account.id && tx.type === 'transfer') {
      delta += tx.amount;
    }
    return delta;
  };

  for (let i = count; i >= 0; i--) {
    const ym = stepYearMonth(targetEndMonth, -i);
    const parsed = dayjs(`${ym}-01`, 'YYYY-MM-DD', true);
    const monthNum = parsed.month() + 1;
    const monthEnd = parsed.endOf('month').format('YYYY-MM-DD');

    let postMonthDelta = 0;
    for (const tx of allTransactions) {
      if (!isPlannedTransaction(tx) && tx.date > monthEnd) {
        postMonthDelta += computeTxDelta(tx);
      }
    }

    const monthEndBalance = account.balance - postMonthDelta;
    rawTrends.push({
      key: ym,
      label: `${monthNum}月`,
      periodLabel: `${parsed.year()}年${monthNum}月`,
      amount: monthEndBalance,
      percentage: 0,
    });
  }

  const trends = rawTrends.slice(1).map((t, idx) => ({
    ...t,
    diffFromPrev: t.amount - rawTrends[idx].amount,
  }));

  const maxAmount = Math.max(...trends.map((t) => Math.max(0, t.amount)), 1);
  for (const t of trends) {
    t.percentage = maxAmount > 0 ? Math.round((Math.max(0, t.amount) / maxAmount) * 100) : 0;
  }

  return trends;
}

function computeHistoricalLoanNetBalance(
  allTransactions: Transaction[],
  monthEnd: string,
  includedAccountIds?: Set<string>
): number {
  const isAccountIncluded = (accountId: string) =>
    !includedAccountIds || includedAccountIds.has(accountId);

  const originById = new Map<
    string,
    { direction: 'lend' | 'borrow'; amount: number; included: boolean }
  >();
  const repaidByOriginId = new Map<string, number>();
  let unlinkedDelta = 0;

  for (const tx of allTransactions) {
    if (tx.type !== 'loan' || isPlannedTransaction(tx) || tx.date > monthEnd) continue;
    if (tx.loanRole === 'origin' && (tx.loanDirection === 'lend' || tx.loanDirection === 'borrow')) {
      originById.set(tx.id, {
        direction: tx.loanDirection,
        amount: tx.amount,
        included: isAccountIncluded(tx.accountId),
      });
    }
  }

  for (const tx of allTransactions) {
    if (tx.type !== 'loan' || isPlannedTransaction(tx) || tx.date > monthEnd || tx.loanRole !== 'repayment') continue;
    if (tx.relatedLoanId && originById.has(tx.relatedLoanId)) {
      repaidByOriginId.set(
        tx.relatedLoanId,
        (repaidByOriginId.get(tx.relatedLoanId) || 0) + tx.amount
      );
    } else if (isAccountIncluded(tx.accountId)) {
      if (tx.loanDirection === 'lend') {
        unlinkedDelta -= tx.amount;
      } else if (tx.loanDirection === 'borrow') {
        unlinkedDelta += tx.amount;
      }
    }
  }

  let loanNet = unlinkedDelta;
  for (const [originId, info] of originById.entries()) {
    if (!info.included) continue;
    const repaid = repaidByOriginId.get(originId) || 0;
    const remaining = Math.max(0, info.amount - repaid);
    loanNet += info.direction === 'lend' ? remaining : -remaining;
  }

  return loanNet;
}

export function computeNetWorthMonthlyTrends(
  accounts: Account[],
  allTransactions: Transaction[],
  targetEndMonth: string,
  count: number = 6
): NetWorthTrendPoint[] {
  const includedIds = getIncludedNetWorthAccountIds(accounts);
  const includedAccounts = accounts.filter((a) => includedIds.has(a.id));
  const currentAccountsSum = includedAccounts.reduce((sum, a) => sum + a.balance, 0);

  const computeIncludedAccountsDelta = (tx: Transaction): number => {
    let delta = 0;
    if (includedIds.has(tx.accountId)) {
      if (tx.type === 'expense') delta -= tx.amount;
      else if (tx.type === 'income') delta += tx.amount;
      else if (tx.type === 'transfer') delta -= tx.amount;
      else if (tx.type === 'reconcile' && tx.reconcileDiff !== undefined) delta += tx.reconcileDiff;
      else if (tx.type === 'loan') {
        if (tx.loanDirection === 'lend' && tx.loanRole === 'origin') delta -= tx.amount;
        else if (tx.loanDirection === 'borrow' && tx.loanRole === 'origin') delta += tx.amount;
        else if (tx.loanDirection === 'lend' && tx.loanRole === 'repayment') delta += tx.amount;
        else if (tx.loanDirection === 'borrow' && tx.loanRole === 'repayment') delta -= tx.amount;
      }
    }
    if (tx.toAccountId && includedIds.has(tx.toAccountId) && tx.type === 'transfer') {
      delta += tx.amount;
    }
    return delta;
  };

  const rawPoints: Omit<NetWorthTrendPoint, 'diffFromPrev'>[] = [];
  for (let i = count; i >= 0; i--) {
    const ym = stepYearMonth(targetEndMonth, -i);
    const baseDate = dayjs(`${ym}-01`, 'YYYY-MM-DD', true);
    const monthNum = baseDate.month() + 1;
    const monthEnd = baseDate.endOf('month').format('YYYY-MM-DD');

    let postMonthDelta = 0;
    for (const tx of allTransactions) {
      if (!isPlannedTransaction(tx) && tx.date > monthEnd) {
        postMonthDelta += computeIncludedAccountsDelta(tx);
      }
    }

    const accountsBalance = currentAccountsSum - postMonthDelta;
    const loanNetBalance = computeHistoricalLoanNetBalance(allTransactions, monthEnd, includedIds);
    rawPoints.push({
      yearMonth: ym,
      label: `${monthNum}月`,
      accountsBalance,
      loanNetBalance,
      amount: accountsBalance + loanNetBalance,
    });
  }

  return rawPoints.slice(1).map((point, idx) => ({
    ...point,
    diffFromPrev: point.amount - rawPoints[idx].amount,
  }));
}
