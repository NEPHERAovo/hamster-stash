import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  bootstrapApp,
  createAccountAndRefresh,
  deleteAccountAndRefresh,
  reloadAllDomainStores,
  toggleAccountIncludeInNetWorthAndRefresh,
} from '../../src/stores/appCoordinator';
import { useAccountStore } from '../../src/stores/useAccountStore';
import { useCategoryStore } from '../../src/stores/useCategoryStore';
import { useLedgerStore } from '../../src/stores/useLedgerStore';
import { usePreferenceStore } from '../../src/stores/usePreferenceStore';
import { useThemeStore } from '../../src/stores/useThemeStore';
import { pluginManager } from '../../src/core/plugin/PluginManager';

describe('appCoordinator', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('bootstrapApp loads accounts, categories, theme, and preferences before transactions and then initializes plugins', async () => {
    const order: string[] = [];

    useAccountStore.setState({
      loadAccounts: vi.fn(async () => {
        await Promise.resolve();
        order.push('accounts');
      }),
      runAutoRepay: vi.fn(async () => {
        order.push('autoRepay');
        return 0;
      }),
    });
    useCategoryStore.setState({
      loadCategories: vi.fn(async () => {
        order.push('categories');
      }),
    });
    useThemeStore.setState({
      loadThemeFromDB: vi.fn(async () => {
        order.push('theme');
      }),
    });
    usePreferenceStore.setState({
      loadPreferencesFromDB: vi.fn(async () => {
        order.push('preferences');
      }),
    });
    useLedgerStore.setState({
      loadTransactions: vi.fn(async () => {
        order.push('transactions');
      }),
      postDuePlannedTransactions: vi.fn(async () => {
        order.push('postPlanned');
        return 0;
      }),
    });

    const pluginInitSpy = vi.spyOn(pluginManager, 'init').mockImplementation(async () => {
      order.push('plugins');
    });

    await bootstrapApp();

    const txIdx = order.indexOf('transactions');
    expect(txIdx).toBeGreaterThan(order.indexOf('accounts'));
    expect(txIdx).toBeGreaterThan(order.indexOf('categories'));
    expect(txIdx).toBeGreaterThan(order.indexOf('theme'));
    expect(txIdx).toBeGreaterThan(order.indexOf('preferences'));
    expect(order.indexOf('plugins')).toBeGreaterThan(txIdx);
    expect(order.indexOf('postPlanned')).toBeGreaterThan(txIdx);
    expect(order.indexOf('autoRepay')).toBeGreaterThan(order.indexOf('postPlanned'));
    expect(pluginInitSpy).toHaveBeenCalledTimes(1);
  });

  it('reloadAllDomainStores reconciles plugins and refreshes transactions when autoRepay creates entries', async () => {
    const loadTxs = vi.fn(async () => undefined);
    useAccountStore.setState({
      loadAccounts: vi.fn(async () => undefined),
      runAutoRepay: vi.fn(async () => 2),
    });
    useCategoryStore.setState({
      loadCategories: vi.fn(async () => undefined),
    });
    useThemeStore.setState({
      loadThemeFromDB: vi.fn(async () => undefined),
    });
    usePreferenceStore.setState({
      loadPreferencesFromDB: vi.fn(async () => undefined),
    });
    useLedgerStore.setState({
      loadTransactions: loadTxs,
      postDuePlannedTransactions: vi.fn(async () => 0),
    });

    const syncPluginsSpy = vi
      .spyOn(pluginManager, 'syncPluginsFromSettings')
      .mockResolvedValue(undefined);
    const emitSpy = vi.spyOn(pluginManager, 'emitHostEvent').mockImplementation(() => undefined);

    await reloadAllDomainStores({
      includeSettings: true,
      syncPlugins: true,
      runAutoRepay: true,
    });

    expect(syncPluginsSpy).toHaveBeenCalledTimes(1);
    expect(emitSpy).toHaveBeenCalledWith('data:imported');
    expect(loadTxs).toHaveBeenCalledTimes(2);
  });

  it('coordinates account mutations with ledger and settlement reloads', async () => {
    const createAccount = vi.fn(async () => ({
      id: 'acct_new',
      name: '新账户',
      type: 'savings' as const,
      balance: 5000,
      currency: 'CNY',
      sortOrder: 1,
      createdAt: '',
      updatedAt: '',
    }));
    const updateAccount = vi.fn(async () => ({
      id: 'acct_new',
      name: '新账户',
      type: 'savings' as const,
      balance: 5000,
      currency: 'CNY',
      sortOrder: 1,
      includeInNetWorth: false,
      createdAt: '',
      updatedAt: '',
    }));
    const deleteAccount = vi.fn(async () => undefined);
    const runAutoRepay = vi.fn(async () => 0);
    const loadTransactions = vi.fn(async () => undefined);
    const loadSettlementSummary = vi.fn(async () => undefined);

    useAccountStore.setState({
      createAccount,
      updateAccount,
      deleteAccount,
      runAutoRepay,
    });
    useLedgerStore.setState({
      loadTransactions,
      loadSettlementSummary,
    });

    await createAccountAndRefresh({ name: '新账户', type: 'savings', initialBalance: 5000 });
    expect(createAccount).toHaveBeenCalledTimes(1);
    expect(loadTransactions).toHaveBeenCalledTimes(1);

    await toggleAccountIncludeInNetWorthAndRefresh('acct_new', false);
    expect(updateAccount).toHaveBeenCalledWith('acct_new', { includeInNetWorth: false });
    expect(loadSettlementSummary).toHaveBeenCalledTimes(1);

    await deleteAccountAndRefresh('acct_new', { migrateToAccountId: 'acct_target' });
    expect(deleteAccount).toHaveBeenCalledWith('acct_new', { migrateToAccountId: 'acct_target' });
    expect(loadTransactions).toHaveBeenCalledTimes(2);
  });
});
