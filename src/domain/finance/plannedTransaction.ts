import type { Transaction } from '../../types/transaction';
import { todayDate } from '../../utils/date';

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

export function isPlannedTransaction(
  tx: Pick<Transaction, 'date' | 'isPlanned'>,
  asOfDate: string = todayDate()
): boolean {
  return Boolean(tx.isPlanned) || isFutureTransactionDate(tx.date, asOfDate);
}
