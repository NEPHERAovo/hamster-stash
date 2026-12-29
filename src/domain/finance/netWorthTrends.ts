import type { Account } from '../../types/account';
import type { Transaction } from '../../types/transaction';
import {
  computeAccountTransactionDelta,
  getIncludedNetWorthAccountIds,
} from './balanceCalculator';
import { isPlannedTransaction } from './plannedTransaction';
import { dayjs, stepYearMonth } from '../../utils/date';
import type { TrendItem } from './periodStats';

export interface NetWorthTrendPoint {
  yearMonth: string;
  label: string;
  accountsBalance: number;
  loanNetBalance: number;
  amount: number;
  diffFromPrev: number | null;
}

function findLargestPassedMonthEndIndex(date: string, monthEnds: string[]): number {
  let lo = 0;
  let hi = monthEnds.length - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (date > monthEnds[mid]) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

export function computeAccountMonthlyBalanceTrends(
  account: Account,
  allTransactions: Transaction[],
  targetEndMonth: string,
  count: number = 6
): TrendItem[] {
  const bucketCount = count + 1;
  const monthMeta: Array<{ ym: string; label: string; periodLabel: string; monthEnd: string }> = [];
  const monthEnds: string[] = [];

  for (let i = count; i >= 0; i--) {
    const ym = stepYearMonth(targetEndMonth, -i);
    const parsed = dayjs(`${ym}-01`, 'YYYY-MM-DD', true);
    const monthNum = parsed.month() + 1;
    const monthEnd = parsed.endOf('month').format('YYYY-MM-DD');
    monthMeta.push({
      ym,
      label: `${monthNum}月`,
      periodLabel: `${parsed.year()}年${monthNum}月`,
      monthEnd,
    });
    monthEnds.push(monthEnd);
  }

  const suffixDelta = new Array<number>(bucketCount).fill(0);
  const firstMonthEnd = monthEnds[0];
  for (const tx of allTransactions) {
    if (tx.date <= firstMonthEnd) continue;
    if (tx.accountId !== account.id && tx.toAccountId !== account.id) continue;
    const delta = computeAccountTransactionDelta(tx, account.id);
    if (delta === 0) continue;
    const idx = findLargestPassedMonthEndIndex(tx.date, monthEnds);
    if (idx >= 0) {
      suffixDelta[idx] += delta;
    }
  }

  for (let b = bucketCount - 2; b >= 0; b--) {
    suffixDelta[b] += suffixDelta[b + 1];
  }

  const rawTrends: TrendItem[] = monthMeta.map((m, idx) => ({
    key: m.ym,
    label: m.label,
    periodLabel: m.periodLabel,
    amount: account.balance - suffixDelta[idx],
    percentage: 0,
  }));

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
  loanTransactions: Transaction[],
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

  for (const tx of loanTransactions) {
    if (tx.date > monthEnd) continue;
    if (tx.loanRole === 'origin' && (tx.loanDirection === 'lend' || tx.loanDirection === 'borrow')) {
      originById.set(tx.id, {
        direction: tx.loanDirection,
        amount: tx.amount,
        included: isAccountIncluded(tx.accountId),
      });
    }
  }

  for (const tx of loanTransactions) {
    if (tx.date > monthEnd || tx.loanRole !== 'repayment') {
      continue;
    }
    if (tx.relatedLoanId && originById.has(tx.relatedLoanId)) {
      repaidByOriginId.set(
        tx.relatedLoanId,
        (repaidByOriginId.get(tx.relatedLoanId) || 0) + tx.amount
      );
    } else if (isAccountIncluded(tx.accountId)) {
      if (tx.loanDirection === 'lend') unlinkedDelta -= tx.amount;
      else if (tx.loanDirection === 'borrow') unlinkedDelta += tx.amount;
    }
  }

  let loanNet = unlinkedDelta;
  for (const [originId, info] of originById.entries()) {
    if (!info.included) continue;
    const remaining = Math.max(0, info.amount - (repaidByOriginId.get(originId) || 0));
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
  let currentAccountsSum = 0;
  for (const a of accounts) {
    if (includedIds.has(a.id)) currentAccountsSum += a.balance;
  }

  const bucketCount = count + 1;
  const monthMeta: Array<{ ym: string; label: string; monthEnd: string }> = [];
  const monthEnds: string[] = [];
  for (let i = count; i >= 0; i--) {
    const ym = stepYearMonth(targetEndMonth, -i);
    const baseDate = dayjs(`${ym}-01`, 'YYYY-MM-DD', true);
    const monthEnd = baseDate.endOf('month').format('YYYY-MM-DD');
    monthMeta.push({
      ym,
      label: `${baseDate.month() + 1}月`,
      monthEnd,
    });
    monthEnds.push(monthEnd);
  }

  const suffixDelta = new Array<number>(bucketCount).fill(0);
  const loanTransactions: Transaction[] = [];
  const firstMonthEnd = monthEnds[0];

  for (const tx of allTransactions) {
    if (isPlannedTransaction(tx)) continue;
    if (tx.type === 'loan') {
      loanTransactions.push(tx);
    }
    if (tx.date <= firstMonthEnd) continue;

    let delta = 0;
    if (includedIds.has(tx.accountId)) {
      delta += computeAccountTransactionDelta(tx, tx.accountId);
    }
    if (tx.toAccountId && tx.toAccountId !== tx.accountId && includedIds.has(tx.toAccountId)) {
      delta += computeAccountTransactionDelta(tx, tx.toAccountId);
    }
    if (delta === 0) continue;

    const idx = findLargestPassedMonthEndIndex(tx.date, monthEnds);
    if (idx >= 0) {
      suffixDelta[idx] += delta;
    }
  }

  for (let b = bucketCount - 2; b >= 0; b--) {
    suffixDelta[b] += suffixDelta[b + 1];
  }

  const rawPoints: Omit<NetWorthTrendPoint, 'diffFromPrev'>[] = monthMeta.map((m, idx) => {
    const accountsBalance = currentAccountsSum - suffixDelta[idx];
    const loanNetBalance =
      loanTransactions.length > 0
        ? computeHistoricalLoanNetBalance(loanTransactions, m.monthEnd, includedIds)
        : 0;
    return {
      yearMonth: m.ym,
      label: m.label,
      accountsBalance,
      loanNetBalance,
      amount: accountsBalance + loanNetBalance,
    };
  });

  return rawPoints.slice(1).map((point, idx) => ({
    ...point,
    diffFromPrev: point.amount - rawPoints[idx].amount,
  }));
}
