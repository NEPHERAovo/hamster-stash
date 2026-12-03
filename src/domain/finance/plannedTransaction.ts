import type { Account } from '../../types/account';
import { isCreditAccount } from '../../types/account';
import type { Transaction } from '../../types/transaction';
import { addDaysToDate, stepYearMonth, todayDate } from '../../utils/date';
import { getIncludedNetWorthAccountIds } from './balanceCalculator';

export interface FutureCashflowOverview {
  hasPlannedTransactions: boolean;
  thisMonthPlannedExpense: number;
  thisMonthPlannedIncome: number;
  nextMonthKey: string;
  nextMonthPlannedExpense: number;
  nextMonthPlannedIncome: number;
  rolling30dPlannedExpense: number;
  liquidSavingsBalance: number;
  creditDebt: number;
  safeToSpendCents: number;
}

export function isFutureTransactionDate(date: string, asOfDate: string = todayDate()): boolean {
  return Boolean(date && date > asOfDate);
}

export function resolveIsPlannedForDate(
  date: string,
  type?: Transaction['type'],
  asOfDate: string = todayDate()
): true | undefined {
  if (type === 'reconcile') return undefined;
  return isFutureTransactionDate(date, asOfDate) ? true : undefined;
}

export function isPlannedTransaction(tx: Pick<Transaction, 'isPlanned'>): boolean {
  return Boolean(tx.isPlanned);
}

export function computeFutureCashflowOverview(params: {
  accounts: Account[];
  transactions: Transaction[];
  currentMonth: string;
  asOfDate?: string;
}): FutureCashflowOverview {
  const { accounts, transactions, currentMonth, asOfDate = todayDate() } = params;
  const includedIds = accounts.length > 0 ? getIncludedNetWorthAccountIds(accounts) : undefined;
  const isTxIncluded = (tx: Transaction) => !includedIds || includedIds.has(tx.accountId);

  let liquidSavingsBalance = 0;
  let creditDebt = 0;
  for (const acct of accounts) {
    if (acct.isArchived) continue;
    if (includedIds && !includedIds.has(acct.id)) continue;
    if (isCreditAccount(acct)) {
      creditDebt += Math.max(0, -acct.balance);
    } else {
      liquidSavingsBalance += acct.balance;
    }
  }

  const nextMonthKey = stepYearMonth(currentMonth, 1);
  const rollingEnd = addDaysToDate(asOfDate, 30);

  let hasPlannedTransactions = false;
  let thisMonthPlannedExpense = 0;
  let thisMonthPlannedIncome = 0;
  let nextMonthPlannedExpense = 0;
  let nextMonthPlannedIncome = 0;
  let rolling30dPlannedExpense = 0;

  for (const tx of transactions) {
    if (!isPlannedTransaction(tx)) continue;
    hasPlannedTransactions = true;
    if (!isTxIncluded(tx)) continue;

    if (tx.date.startsWith(currentMonth)) {
      if (tx.type === 'expense') {
        thisMonthPlannedExpense += tx.amount;
      } else if (tx.type === 'income' && !tx.offsetTransactionId) {
        thisMonthPlannedIncome += tx.amount;
      }
    } else if (tx.date.startsWith(nextMonthKey)) {
      if (tx.type === 'expense') {
        nextMonthPlannedExpense += tx.amount;
      } else if (tx.type === 'income' && !tx.offsetTransactionId) {
        nextMonthPlannedIncome += tx.amount;
      }
    }

    if (tx.type === 'expense' && tx.date <= rollingEnd) {
      rolling30dPlannedExpense += tx.amount;
    }
  }

  const safeToSpendCents = liquidSavingsBalance - creditDebt - rolling30dPlannedExpense;

  return {
    hasPlannedTransactions,
    thisMonthPlannedExpense,
    thisMonthPlannedIncome,
    nextMonthKey,
    nextMonthPlannedExpense,
    nextMonthPlannedIncome,
    rolling30dPlannedExpense,
    liquidSavingsBalance,
    creditDebt,
    safeToSpendCents,
  };
}
