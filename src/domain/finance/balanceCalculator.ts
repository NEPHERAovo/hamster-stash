import type { Transaction } from '../../types/transaction';
import type { Account } from '../../types/account';
import { getAmortizeConfig, computeAmortizedMonthlyAmount } from './amortization';
import { isPlannedTransaction } from './plannedTransaction';

export interface StatsFilterOptions {
  includedAccountIds?: Set<string>;
}

export function getIncludedNetWorthAccountIds(accounts: Account[]): Set<string> {
  return new Set(
    accounts
      .filter((a) => !a.isArchived && a.includeInNetWorth !== false)
      .map((a) => a.id)
  );
}

export type AccountEffectTransaction = Pick<
  Transaction,
  'type' | 'amount' | 'accountId' | 'toAccountId' | 'reconcileDiff' | 'loanDirection' | 'loanRole' | 'isPlanned'
>;

export function getTransactionAccountEffects(
  tx: (AccountEffectTransaction & { deletedAt?: string }) | undefined
): Array<[string, number]> {
  if (!tx || tx.deletedAt || isPlannedTransaction(tx)) return [];
  if (tx.type === 'expense') return [[tx.accountId, -tx.amount]];
  if (tx.type === 'income') return [[tx.accountId, tx.amount]];
  if (tx.type === 'transfer') {
    const effects: Array<[string, number]> = [[tx.accountId, -tx.amount]];
    if (tx.toAccountId) effects.push([tx.toAccountId, tx.amount]);
    return effects;
  }
  if (tx.type === 'reconcile' && tx.reconcileDiff !== undefined) {
    return [[tx.accountId, tx.reconcileDiff]];
  }
  if (tx.type === 'loan') {
    const isOutflow =
      (tx.loanDirection === 'lend' && tx.loanRole === 'origin') ||
      (tx.loanDirection === 'borrow' && tx.loanRole === 'repayment');
    const isInflow =
      (tx.loanDirection === 'borrow' && tx.loanRole === 'origin') ||
      (tx.loanDirection === 'lend' && tx.loanRole === 'repayment');
    if (isOutflow) return [[tx.accountId, -tx.amount]];
    if (isInflow) return [[tx.accountId, tx.amount]];
  }
  return [];
}

export function computeAccountTransactionDelta(
  tx: AccountEffectTransaction,
  accountId: string
): number {
  let delta = 0;
  for (const [acctId, effect] of getTransactionAccountEffects(tx)) {
    if (acctId === accountId) {
      delta += effect;
    }
  }
  return delta;
}

export function filterTransactionsByIncludedAccounts(
  transactions: Transaction[],
  includedAccountIds?: Set<string>
): Transaction[] {
  if (!includedAccountIds) return transactions;
  return transactions.filter((t) => includedAccountIds.has(t.accountId));
}

export interface MonthSummary {
  totalIncome: number;    // 单位：分
  totalExpense: number;   // 单位：分
  netBalance: number;     // 净结余 (单位：分)
  retentionRate: number;  // 结余留存率 (0 ~ 100 整数百分比)
  plannedIncome?: number;
  plannedExpense?: number;
}

export function buildExpenseNoteMap(
  transactions: Transaction[],
  categoryNames: Map<string, string>
): Map<string, string> {
  const map = new Map<string, string>();
  for (const tx of transactions) {
    if (tx.type === 'expense') {
      map.set(tx.id, tx.note || categoryNames.get(tx.categoryId) || '支出');
    }
  }
  return map;
}

export function sortTransactionsChronologicallyDesc(transactions: Transaction[]): Transaction[] {
  const keyed = transactions.map((tx) => {
    const time = tx.createdAt || `${tx.date}T00:00:00.000Z`;
    const parsedMs = new Date(time).getTime();
    return {
      tx,
      time,
      ms: Number.isNaN(parsedMs) ? NaN : parsedMs,
    };
  });
  keyed.sort((a, b) => {
    const dateCmp = b.tx.date.localeCompare(a.tx.date);
    if (dateCmp !== 0) return dateCmp;
    if (!Number.isNaN(a.ms) && !Number.isNaN(b.ms) && a.ms !== b.ms) {
      return b.ms - a.ms;
    }
    const cmp = b.time.localeCompare(a.time);
    if (cmp !== 0) return cmp;
    return b.tx.id.localeCompare(a.tx.id);
  });
  return keyed.map((entry) => entry.tx);
}

export interface AccountCashflowSummary {
  flowIn: number;
  flowOut: number;
  netFlow: number;
}

function accumulateAccountCashflow(
  t: Transaction,
  accountId: string,
  target: AccountCashflowSummary
): void {
  if (t.accountId === accountId) {
    if (t.type === 'expense') target.flowOut += t.amount;
    else if (t.type === 'income') target.flowIn += t.amount;
    else if (t.type === 'transfer') target.flowOut += t.amount;
    else if (t.type === 'loan') {
      if (t.loanDirection === 'lend' && t.loanRole === 'origin') target.flowOut += t.amount;
      else if (t.loanDirection === 'borrow' && t.loanRole === 'origin') target.flowIn += t.amount;
      else if (t.loanDirection === 'lend' && t.loanRole === 'repayment') target.flowIn += t.amount;
      else if (t.loanDirection === 'borrow' && t.loanRole === 'repayment') target.flowOut += t.amount;
    }
  } else if (t.toAccountId === accountId && t.type === 'transfer') {
    target.flowIn += t.amount;
  }
}

export function computeAccountCashflow(
  transactions: Transaction[],
  accountId: string,
  monthKey?: string
): AccountCashflowSummary {
  const summary: AccountCashflowSummary = { flowIn: 0, flowOut: 0, netFlow: 0 };

  for (const t of transactions) {
    if (isPlannedTransaction(t)) continue;
    if (monthKey && !t.date.startsWith(monthKey)) continue;
    accumulateAccountCashflow(t, accountId, summary);
  }

  summary.netFlow = summary.flowIn - summary.flowOut;
  return summary;
}

export function computeAccountMonthlyCashflowMap(
  transactions: Transaction[],
  accountId: string
): Map<string, AccountCashflowSummary> {
  const map = new Map<string, AccountCashflowSummary>();

  for (const t of transactions) {
    if (isPlannedTransaction(t)) continue;
    const ym = t.date.slice(0, 7);
    let summary = map.get(ym);
    if (!summary) {
      summary = { flowIn: 0, flowOut: 0, netFlow: 0 };
      map.set(ym, summary);
    }
    accumulateAccountCashflow(t, accountId, summary);
  }

  for (const summary of map.values()) {
    summary.netFlow = summary.flowIn - summary.flowOut;
  }

  return map;
}

/**
 * 构建全量流水中的支出抵扣映射表 (Map<expenseId, totalOffsetAmount>)
 */
export function buildOffsetMap(allTransactions: Transaction[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const tx of allTransactions) {
    if (tx.type === 'income' && tx.offsetTransactionId && !isPlannedTransaction(tx)) {
      const current = map.get(tx.offsetTransactionId) || 0;
      map.set(tx.offsetTransactionId, current + tx.amount);
    }
  }
  return map;
}

/**
 * 计算某笔支出的实际净额（扣除所有关联的 AA 分摊/报销到账收入）
 */
export function computeEffectiveExpenseAmount(
  tx: Transaction,
  offsetMap: Map<string, number>
): number {
  if (tx.type !== 'expense') return 0;
  const offset = offsetMap.get(tx.id) || 0;
  return Math.max(0, tx.amount - offset);
}

/**
 * 计算某月份流水的收支结余汇总
 * @param transactions 当前月份或周期的流水
 * @param allTransactions 全量流水（用于支持跨月/跨周期抵扣，若未传则基于 transactions 构建）
 */
export function computeMonthSummary(
  transactions: Transaction[],
  allTransactions?: Transaction[],
  options?: {
    includedAccountIds?: Set<string>;
    currentMonth?: string;
    isAmortizationEnabled?: boolean;
  }
): MonthSummary {
  const allTxs = allTransactions || transactions;
  const filteredAll = filterTransactionsByIncludedAccounts(allTxs, options?.includedAccountIds);
  const filteredCurrent = filterTransactionsByIncludedAccounts(transactions, options?.includedAccountIds);

  const offsetMap = buildOffsetMap(filteredAll);
  let totalIncome = 0;
  let totalExpense = 0;
  let plannedIncome = 0;
  let plannedExpense = 0;

  for (const tx of filteredCurrent) {
    if (tx.type === 'income' && !tx.offsetTransactionId) {
      if (isPlannedTransaction(tx)) {
        plannedIncome += tx.amount;
      } else {
        totalIncome += tx.amount;
      }
    }
  }

  const targetMonth = options?.currentMonth || (transactions.length > 0 ? transactions[0].date.slice(0, 7) : undefined);

  if (options?.isAmortizationEnabled && targetMonth) {
    for (const t of filteredAll) {
      if (t.type !== 'expense') continue;
      if (isPlannedTransaction(t)) {
        if (getAmortizeConfig(t)) {
          plannedExpense += computeAmortizedMonthlyAmount(t, targetMonth);
        } else if (t.date.startsWith(targetMonth)) {
          plannedExpense += t.amount;
        }
        continue;
      }
      if (getAmortizeConfig(t)) {
        totalExpense += computeAmortizedMonthlyAmount(t, targetMonth, offsetMap);
      } else if (t.date.startsWith(targetMonth)) {
        totalExpense += computeEffectiveExpenseAmount(t, offsetMap);
      }
    }
  } else {
    for (const tx of filteredCurrent) {
      if (tx.type !== 'expense') continue;
      if (isPlannedTransaction(tx)) {
        plannedExpense += tx.amount;
      } else {
        totalExpense += computeEffectiveExpenseAmount(tx, offsetMap);
      }
    }
  }

  const netBalance = totalIncome - totalExpense;
  const retentionRate =
    totalIncome > 0 ? Math.max(0, Math.min(100, Math.round((netBalance / totalIncome) * 100))) : 0;

  return {
    totalIncome,
    totalExpense,
    netBalance,
    retentionRate,
    plannedIncome,
    plannedExpense,
  };
}

/**
 * 分转元字符串格式化（例如 1050 分 -> "10.50"）
 */
export function centsToYuan(cents: number): string {
  const isNegative = cents < 0;
  const abs = Math.abs(cents);
  const yuan = Math.floor(abs / 100);
  const remainder = abs % 100;
  const str = `${yuan}.${remainder.toString().padStart(2, '0')}`;
  return isNegative ? `-${str}` : str;
}

/**
 * 元数值或字符串转为整数分（例如 "10.50" 或 10.5 -> 1050）
 */
export function yuanToCents(val: string | number): number {
  if (typeof val === 'number') {
    return Math.round(val * 100);
  }
  const clean = val.replace(/[^\d.-]/g, '').trim();
  const num = parseFloat(clean);
  if (isNaN(num)) return 0;
  return Math.round(num * 100);
}
