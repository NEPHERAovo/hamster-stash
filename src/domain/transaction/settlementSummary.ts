import type { Transaction } from '../../types/transaction';
import { currentYearMonth } from '../../utils/date';
import { computePendingInstallments, type ActiveInstallment } from '../finance/amortization';
import { buildOffsetMap } from '../finance/balanceCalculator';
import { isPlannedTransaction } from '../finance/plannedTransaction';

export interface PendingSettlementSummary {
  lendPendingAmount: number;
  reimbPendingAmount: number;
  borrowPendingAmount: number;
  installmentPendingAmount: number;
  netPendingAmount: number;
  pendingLoans: Transaction[];
  pendingReimbursements: Transaction[];
  pendingInstallments: ActiveInstallment[];
  excludedTransactionIds?: string[];
}

export function computePendingSettlementSummary(
  all: Transaction[],
  options?: {
    currentMonth?: string;
    includedAccountIds?: Set<string>;
  }
): PendingSettlementSummary {
  const includedIds = options?.includedAccountIds;
  const isIncluded = (tx: Transaction) => !includedIds || includedIds.has(tx.accountId);

  let lendPendingAmount = 0;
  let reimbPendingAmount = 0;
  let borrowPendingAmount = 0;

  const pendingLoans: Transaction[] = [];
  const pendingReimbursements: Transaction[] = [];
  const excludedTransactionIds: string[] = [];

  for (const t of all) {
    if (isPlannedTransaction(t)) continue;

    if (t.isReimbursable && t.reimburseStatus === 'pending') {
      pendingReimbursements.push(t);
      if (isIncluded(t)) {
        reimbPendingAmount += t.amount;
      } else {
        excludedTransactionIds.push(t.id);
      }
    }

    if (t.type === 'loan' && t.loanRole === 'origin' && t.loanStatus !== 'settled') {
      const remaining = Math.max(0, t.amount - (t.repaidAmount || 0));
      if (remaining > 0) {
        pendingLoans.push(t);
        if (isIncluded(t)) {
          if (t.loanDirection === 'lend') {
            lendPendingAmount += remaining;
          } else if (t.loanDirection === 'borrow') {
            borrowPendingAmount += remaining;
          }
        } else {
          excludedTransactionIds.push(t.id);
        }
      }
    }
  }

  const filteredAll = all.filter((t) => !isPlannedTransaction(t));
  const offsetMap = buildOffsetMap(filteredAll);
  const { installments } = computePendingInstallments(
    filteredAll,
    options?.currentMonth || currentYearMonth(),
    offsetMap
  );

  let installmentPendingAmount = 0;
  for (const inst of installments) {
    if (isIncluded(inst.transaction)) {
      installmentPendingAmount += inst.remainingDebt;
    } else {
      excludedTransactionIds.push(inst.transaction.id);
    }
  }

  const netPendingAmount =
    lendPendingAmount + reimbPendingAmount - (borrowPendingAmount + installmentPendingAmount);

  return {
    lendPendingAmount,
    reimbPendingAmount,
    borrowPendingAmount,
    installmentPendingAmount,
    netPendingAmount,
    pendingLoans,
    pendingReimbursements,
    pendingInstallments: installments,
    excludedTransactionIds,
  };
}
