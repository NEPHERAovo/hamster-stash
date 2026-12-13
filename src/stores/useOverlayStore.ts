import { create } from 'zustand';
import { isCreditAccount, type Account } from '../types/account';
import type { Transaction } from '../types/transaction';

export interface BudgetModalTarget {
  month: string;
  expenseCents: number;
  plannedExpenseCents: number;
}

export interface TransferOverlayRequest {
  txId?: string;
  defaultFromId?: string;
  defaultToId?: string;
}

interface OverlayState {
  openSubPageCount: number;
  openModalCount: number;
  isAddTxOpen: boolean;
  editingTxId: string | null;
  transferRequest: TransferOverlayRequest | null;
  reconcileAccountId: string | null;
  inspectingReconcileTxId: string | null;
  budgetModalTarget: BudgetModalTarget | null;
  freshTxId: string | null;
  incrementSubPage: () => void;
  decrementSubPage: () => void;
  incrementModal: () => void;
  decrementModal: () => void;
  openAddTransaction: () => void;
  toggleAddTransaction: () => void;
  closeTransactionModal: () => void;
  openTransaction: (tx: Transaction, allTransactions: Transaction[]) => void;
  openTransferForAccount: (account: Account, allAccounts: Account[]) => void;
  closeTransferModal: () => void;
  openReconcileModal: (accountId: string) => void;
  closeReconcileModal: () => void;
  closeReconcileRecordModal: () => void;
  openBudgetModal: (target: BudgetModalTarget) => void;
  closeBudgetModal: () => void;
  setFreshTxId: (id: string | null) => void;
}

export const useOverlayStore = create<OverlayState>((set) => ({
  openSubPageCount: 0,
  openModalCount: 0,
  isAddTxOpen: false,
  editingTxId: null,
  transferRequest: null,
  reconcileAccountId: null,
  inspectingReconcileTxId: null,
  budgetModalTarget: null,
  freshTxId: null,

  incrementSubPage: () => set((s) => ({ openSubPageCount: s.openSubPageCount + 1 })),
  decrementSubPage: () => set((s) => ({ openSubPageCount: Math.max(0, s.openSubPageCount - 1) })),
  incrementModal: () => set((s) => ({ openModalCount: s.openModalCount + 1 })),
  decrementModal: () => set((s) => ({ openModalCount: Math.max(0, s.openModalCount - 1) })),

  openAddTransaction: () => set({ editingTxId: null, isAddTxOpen: true }),
  toggleAddTransaction: () =>
    set((s) =>
      s.isAddTxOpen || s.editingTxId
        ? { isAddTxOpen: false, editingTxId: null }
        : { isAddTxOpen: true, editingTxId: null }
    ),
  closeTransactionModal: () => set({ isAddTxOpen: false, editingTxId: null }),

  openTransaction: (tx, allTransactions) => {
    const originalTxId = (tx.ext?.amortize as Record<string, unknown> | undefined)
      ?.originalTxId as string | undefined;
    const targetTx = allTransactions.find((t) => t.id === (originalTxId ?? tx.id)) || tx;

    if (targetTx.type === 'transfer') {
      set({ transferRequest: { txId: targetTx.id } });
    } else if (targetTx.type === 'reconcile') {
      set({ inspectingReconcileTxId: targetTx.id });
    } else {
      set({ editingTxId: targetTx.id, isAddTxOpen: true });
    }
  },

  openTransferForAccount: (acct, allAccounts) => {
    if (isCreditAccount(acct)) {
      const defaultFromId =
        acct.repaymentAccountId ||
        allAccounts.find((a) => !a.isArchived && a.id !== acct.id)?.id;
      set({ transferRequest: { defaultFromId, defaultToId: acct.id } });
    } else {
      set({ transferRequest: { defaultFromId: acct.id } });
    }
  },

  closeTransferModal: () => set({ transferRequest: null }),
  openReconcileModal: (accountId) => set({ reconcileAccountId: accountId }),
  closeReconcileModal: () => set({ reconcileAccountId: null }),
  closeReconcileRecordModal: () => set({ inspectingReconcileTxId: null }),
  openBudgetModal: (target) => set({ budgetModalTarget: target }),
  closeBudgetModal: () => set({ budgetModalTarget: null }),
  setFreshTxId: (id) => set({ freshTxId: id }),
}));
