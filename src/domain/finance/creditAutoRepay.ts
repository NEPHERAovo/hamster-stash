import type { Transaction } from '../../types/transaction';
import { dayjs, stepYearMonth } from '../../utils/date';
import { hashString16 } from '../../utils/hash';

export interface DueRepaymentCycle {
  repayDate: string;
  statementEndDate: string;
}

export function clampDayInMonth(yearMonth: string, dayOfMonth: number): string {
  const base = dayjs(`${yearMonth}-01`, 'YYYY-MM-DD', true);
  if (!base.isValid()) return `${yearMonth}-01`;
  const clamped = Math.min(Math.max(1, Math.trunc(dayOfMonth)), base.daysInMonth());
  return base.date(clamped).format('YYYY-MM-DD');
}

export function resolveStatementEndDate(
  repayYearMonth: string,
  billingDay: number,
  repaymentDay: number
): string {
  const statementMonth =
    repaymentDay > billingDay ? repayYearMonth : stepYearMonth(repayYearMonth, -1);
  return clampDayInMonth(statementMonth, billingDay);
}

export function enumerateDueRepaymentCycles(params: {
  billingDay: number;
  repaymentDay: number;
  enabledFrom: string;
  asOfDate: string;
}): DueRepaymentCycle[] {
  const { billingDay, repaymentDay, enabledFrom, asOfDate } = params;
  if (enabledFrom > asOfDate) return [];

  const startMonth = enabledFrom.slice(0, 7);
  const endMonth = asOfDate.slice(0, 7);
  const cycles: DueRepaymentCycle[] = [];

  let cursor = startMonth;
  let guard = 0;
  while (cursor <= endMonth && guard < 240) {
    const repayDate = clampDayInMonth(cursor, repaymentDay);
    if (repayDate >= enabledFrom && repayDate <= asOfDate) {
      cycles.push({
        repayDate,
        statementEndDate: resolveStatementEndDate(cursor, billingDay, repaymentDay),
      });
    }
    cursor = stepYearMonth(cursor, 1);
    guard += 1;
  }

  return cycles;
}

export function computeAccountBalanceDelta(tx: Transaction, accountId: string): number {
  if (tx.type === 'expense') {
    return tx.accountId === accountId ? -tx.amount : 0;
  }
  if (tx.type === 'income') {
    return tx.accountId === accountId ? tx.amount : 0;
  }
  if (tx.type === 'transfer') {
    let delta = 0;
    if (tx.accountId === accountId) delta -= tx.amount;
    if (tx.toAccountId === accountId) delta += tx.amount;
    return delta;
  }
  if (tx.type === 'reconcile') {
    return tx.accountId === accountId && tx.reconcileDiff !== undefined ? tx.reconcileDiff : 0;
  }
  if (tx.type === 'loan' && tx.accountId === accountId) {
    if (tx.loanDirection === 'lend' && tx.loanRole === 'origin') return -tx.amount;
    if (tx.loanDirection === 'borrow' && tx.loanRole === 'origin') return tx.amount;
    if (tx.loanDirection === 'lend' && tx.loanRole === 'repayment') return tx.amount;
    if (tx.loanDirection === 'borrow' && tx.loanRole === 'repayment') return -tx.amount;
  }
  return 0;
}

export function computeAutoRepayDueAmount(params: {
  creditAccountId: string;
  currentAccountBalance: number;
  allAccountTxs: Transaction[];
  statementEndDate: string;
  repayDate: string;
}): number {
  const {
    creditAccountId,
    currentAccountBalance,
    allAccountTxs,
    statementEndDate,
    repayDate,
  } = params;

  const currentDebt = Math.max(0, -currentAccountBalance);
  if (currentDebt <= 0) return 0;

  let allTxNet = 0;
  let txNetAtStatementEnd = 0;
  let repaidAfterStatement = 0;

  for (const tx of allAccountTxs) {
    if (tx.isPlanned) continue;
    const delta = computeAccountBalanceDelta(tx, creditAccountId);
    allTxNet += delta;
    if (tx.date <= statementEndDate) {
      txNetAtStatementEnd += delta;
    } else if (
      tx.date <= repayDate &&
      tx.type === 'transfer' &&
      tx.toAccountId === creditAccountId
    ) {
      repaidAfterStatement += tx.amount;
    }
  }

  // Account balance may include an untracked opening baseline in fixtures or legacy imports.
  const untrackedBaseline = currentAccountBalance - allTxNet;
  const balanceAtStatementEnd = untrackedBaseline + txNetAtStatementEnd;
  const statementDebt = Math.max(0, -balanceAtStatementEnd);
  if (statementDebt <= 0) return 0;

  const remainingStatementDue = Math.max(0, statementDebt - repaidAfterStatement);
  return Math.min(remainingStatementDue, currentDebt);
}

export function buildAutoRepayTransactionId(creditAccountId: string, repayDate: string): string {
  return `tx_repay_${hashString16(`${creditAccountId}|${repayDate}`)}`;
}

export function hasAutoRepayRecordForCycle(
  rawTxs: Transaction[],
  creditAccountId: string,
  repayDate: string
): boolean {
  const deterministicId = buildAutoRepayTransactionId(creditAccountId, repayDate);
  return rawTxs.some(
    (tx) =>
      tx.id === deterministicId ||
      (tx.ext?.autoRepayCreditAccountId === creditAccountId && tx.ext?.autoRepayDate === repayDate)
  );
}
