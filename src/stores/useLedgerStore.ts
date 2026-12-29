import { create } from 'zustand';
import type { Transaction } from '../types/transaction';
import { core } from '../core';
import { getIncludedNetWorthAccountIds } from '../domain/finance/balanceCalculator';
import type {
  CreateTransactionInput,
  ReconcileInput,
  PendingSettlementSummary,
} from '../domain/transaction/transactionService';
import { useAccountStore } from './useAccountStore';
import { currentYearMonth, todayDate } from '../utils/date';

interface LedgerState {
  currentMonth: string;
  transactions: Transaction[];
  settlementSummary: PendingSettlementSummary;
  loading: boolean;
  isInitialLoaded: boolean;
  setCurrentMonth: (month: string) => void;
  loadTransactions: () => Promise<void>;
  loadMonth: (month?: string) => Promise<void>;
  loadSettlementSummary: () => Promise<void>;
  recordTransaction: (input: CreateTransactionInput) => Promise<Transaction>;
  deleteTransaction: (id: string) => Promise<void>;
  updateTransaction: (id: string, patch: Partial<CreateTransactionInput>) => Promise<Transaction>;
  reconcileAccount: (input: ReconcileInput) => Promise<void>;
  settleReimbursement: (txId: string, toAccountId: string) => Promise<void>;
  settleLoanOrigin: (originLoanId: string, settleAccountId: string) => Promise<void>;
  postDuePlannedTransactions: () => Promise<number>;
  importTransactions: (
    records: {
      id?: string;
      type: Transaction['type'];
      amount: number;
      date: string;
      createdAt?: string;
      categoryId: string;
      accountId: string;
      note?: string;
      isReimbursable?: boolean;
      ext?: Record<string, unknown>;
    }[],
    syncAccountBalance?: boolean
  ) => Promise<{ importedCount: number }>;
}

const initialSettlementSummary: PendingSettlementSummary = {
  lendPendingAmount: 0,
  reimbPendingAmount: 0,
  borrowPendingAmount: 0,
  installmentPendingAmount: 0,
  netPendingAmount: 0,
  pendingLoans: [],
  pendingReimbursements: [],
  pendingInstallments: [],
};

let ledgerLoadSeq = 0;
let settlementLoadSeq = 0;

export const useLedgerStore = create<LedgerState>((set, get) => {
  const refreshAccountsAndLedger = async () => {
    const seq = ++ledgerLoadSeq;
    await core.init();
    const [accounts, all] = await Promise.all([
      core.acctService.listAccounts(),
      core.txService.listTransactions(),
    ]);
    const currentMonth = get().currentMonth || currentYearMonth();
    const includedAccountIds =
      accounts.length > 0 ? getIncludedNetWorthAccountIds(accounts) : undefined;
    const settlementSummary = await core.txService.getPendingSettlementSummary(all, {
      currentMonth,
      includedAccountIds,
    });
    if (seq !== ledgerLoadSeq) return;
    useAccountStore.getState().replaceAccounts(accounts);
    set({
      transactions: all,
      settlementSummary,
      loading: false,
      isInitialLoaded: true,
    });
  };

  return {
    currentMonth: currentYearMonth(),
    transactions: [],
    settlementSummary: initialSettlementSummary,
    loading: false,
    isInitialLoaded: false,

    setCurrentMonth: (month: string) => {
      set({ currentMonth: month });
    },

    loadSettlementSummary: async () => {
      const seq = ++settlementLoadSeq;
      await core.init();
      const accounts = useAccountStore.getState().accounts;
      const includedAccountIds =
        accounts.length > 0 ? getIncludedNetWorthAccountIds(accounts) : undefined;
      const settlementSummary = await core.txService.getPendingSettlementSummary(undefined, {
        includedAccountIds,
      });
      if (seq !== settlementLoadSeq) return;
      set({ settlementSummary });
    },

    loadTransactions: async () => {
      const seq = ++ledgerLoadSeq;
      set({ loading: true });
      try {
        await core.init();

        const all = await core.txService.listTransactions();
        const currentMonth = get().currentMonth || currentYearMonth();
        const accounts = useAccountStore.getState().accounts;
        const includedAccountIds =
          accounts.length > 0 ? getIncludedNetWorthAccountIds(accounts) : undefined;
        const settlementSummary = await core.txService.getPendingSettlementSummary(all, {
          currentMonth,
          includedAccountIds,
        });

        if (seq !== ledgerLoadSeq) return;
        set({
          transactions: all,
          settlementSummary,
          loading: false,
          isInitialLoaded: true,
        });
      } catch (err) {
        if (seq === ledgerLoadSeq) {
          set({ loading: false });
        }
        throw err;
      }
    },

    loadMonth: async (targetMonth?: string) => {
      const month = targetMonth || get().currentMonth;
      set({ currentMonth: month });
      await get().loadTransactions();
    },

    recordTransaction: async (input) => {
      await core.init();
      const tx = await core.txService.recordTransaction(input);
      await refreshAccountsAndLedger();
      return tx;
    },

    deleteTransaction: async (id) => {
      await core.init();
      await core.txService.deleteTransaction(id);
      await refreshAccountsAndLedger();
    },

    updateTransaction: async (id, patch) => {
      await core.init();
      const updated = await core.txService.updateTransaction(id, patch);
      await refreshAccountsAndLedger();
      return updated;
    },

    reconcileAccount: async (input) => {
      await core.init();
      await core.txService.reconcileAccount(input);
      await refreshAccountsAndLedger();
    },

    settleReimbursement: async (txId, toAccountId) => {
      await core.init();
      await core.txService.settleReimbursement(txId, toAccountId);
      await refreshAccountsAndLedger();
    },

    settleLoanOrigin: async (originLoanId, settleAccountId) => {
      await core.init();
      await core.txService.settleLoanOrigin(originLoanId, settleAccountId);
      await refreshAccountsAndLedger();
    },

    postDuePlannedTransactions: async () => {
      const state = get();
      if (state.isInitialLoaded) {
        const today = todayDate();
        const hasDue = state.transactions.some((item) => item.isPlanned && item.date <= today);
        if (!hasDue) {
          return 0;
        }
      }
      await core.init();
      const postedCount = await core.txService.postDuePlannedTransactions();
      if (postedCount > 0) {
        await refreshAccountsAndLedger();
      }
      return postedCount;
    },

    importTransactions: async (records, syncAccountBalance = true) => {
      await core.init();
      const res = await core.txService.importTransactions(records, syncAccountBalance);
      await refreshAccountsAndLedger();
      return res;
    },
  };
});
