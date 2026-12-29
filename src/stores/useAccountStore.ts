import { create } from 'zustand';
import { isCreditAccount, type Account } from '../types/account';
import { core } from '../core';
import type {
  CreateAccountInput,
  DeleteAccountOptions,
  UpdateAccountInput,
} from '../domain/account/accountService';

interface AccountState {
  accounts: Account[];
  activeAccountId: string | null;
  loading: boolean;
  loadAccounts: () => Promise<void>;
  replaceAccounts: (accounts: Account[]) => void;
  createAccount: (input: CreateAccountInput) => Promise<Account>;
  updateAccount: (id: string, patch: UpdateAccountInput) => Promise<Account>;
  deleteAccount: (id: string, options?: DeleteAccountOptions) => Promise<void>;
  runAutoRepay: () => Promise<number>;
  setActiveAccount: (id: string | null) => void;
}

let accountLoadSeq = 0;

export const useAccountStore = create<AccountState>((set, get) => ({
  accounts: [],
  activeAccountId: null,
  loading: false,

  loadAccounts: async () => {
    const seq = ++accountLoadSeq;
    set({ loading: true });
    try {
      await core.init();
      const accounts = await core.acctService.listAccounts();
      if (seq !== accountLoadSeq) return;
      set({ accounts, loading: false });
    } catch (err) {
      if (seq === accountLoadSeq) {
        set({ loading: false });
      }
      throw err;
    }
  },

  replaceAccounts: (accounts) => {
    accountLoadSeq += 1;
    set({ accounts, loading: false });
  },

  createAccount: async (input) => {
    await core.init();
    const acct = await core.acctService.createAccount(input);
    const accounts = await core.acctService.listAccounts();
    set({ accounts });
    return acct;
  },

  updateAccount: async (id, patch) => {
    await core.init();
    const acct = await core.acctService.updateAccount(id, patch);
    const accounts = await core.acctService.listAccounts();
    set({ accounts });
    return acct;
  },

  deleteAccount: async (id, options) => {
    await core.init();
    await core.acctService.deleteAccount(id, options);
    const accounts = await core.acctService.listAccounts();
    set({ accounts });
  },

  runAutoRepay: async () => {
    const loadedAccounts = get().accounts;
    if (
      loadedAccounts.length > 0 &&
      !loadedAccounts.some(
        (acct) =>
          isCreditAccount(acct) &&
          !acct.isArchived &&
          acct.autoRepay &&
          acct.billingDay &&
          acct.repaymentDay &&
          acct.repaymentAccountId
      )
    ) {
      return 0;
    }
    await core.init();
    const result = await core.creditAutoRepayService.runAutoRepayIfNeeded();
    if (result.createdCount > 0) {
      const accounts = await core.acctService.listAccounts();
      set({ accounts });
    }
    return result.createdCount;
  },

  setActiveAccount: (id) => set({ activeAccountId: id }),
}));
