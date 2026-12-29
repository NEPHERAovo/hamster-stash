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

export function computeAccountMonthlyBalanceTrends(
  account: Account,
  allTransactions: Transaction[],
  targetEndMonth: string,
  count: number = 6
): TrendItem[] {
  const rawTrends: TrendItem[] = [];

  for (let i = count; i >= 0; i--) {
    const ym = stepYearMonth(targetEndMonth, -i);
    const parsed = dayjs(`${ym}-01`, 'YYYY-MM-DD', true);
    const monthNum = parsed.month() + 1;
    const monthEnd = parsed.endOf('month').format('YYYY-MM-DD');

    let postMonthDelta = 0;
    for (const tx of allTransactions) {
      if (tx.date > monthEnd) {
        postMonthDelta += computeAccountTransactionDelta(tx, account.id);
      }
    }

    rawTrends.push({
      key: ym,
      label: `${monthNum}月`,
      periodLabel: `${parsed.year()}年${monthNum}月`,
      amount: account.balance - postMonthDelta,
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
    if (
      tx.type !== 'loan' ||
      isPlannedTransaction(tx) ||
      tx.date > monthEnd ||
      tx.loanRole !== 'repayment'
    ) {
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
  const currentAccountsSum = accounts
    .filter((a) => includedIds.has(a.id))
    .reduce((sum, a) => sum + a.balance, 0);

  const rawPoints: Omit<NetWorthTrendPoint, 'diffFromPrev'>[] = [];
  for (let i = count; i >= 0; i--) {
    const ym = stepYearMonth(targetEndMonth, -i);
    const baseDate = dayjs(`${ym}-01`, 'YYYY-MM-DD', true);
    const monthEnd = baseDate.endOf('month').format('YYYY-MM-DD');

    let postMonthDelta = 0;
    for (const tx of allTransactions) {
      if (isPlannedTransaction(tx) || tx.date <= monthEnd) continue;
      if (includedIds.has(tx.accountId)) {
        postMonthDelta += computeAccountTransactionDelta(tx, tx.accountId);
      }
      if (tx.toAccountId && tx.toAccountId !== tx.accountId && includedIds.has(tx.toAccountId)) {
        postMonthDelta += computeAccountTransactionDelta(tx, tx.toAccountId);
      }
    }

    const accountsBalance = currentAccountsSum - postMonthDelta;
    const loanNetBalance = computeHistoricalLoanNetBalance(allTransactions, monthEnd, includedIds);
    rawPoints.push({
      yearMonth: ym,
      label: `${baseDate.month() + 1}月`,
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
