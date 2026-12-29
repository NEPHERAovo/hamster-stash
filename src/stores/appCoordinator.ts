import { pluginManager } from '../core/plugin/PluginManager';
import type {
  CreateAccountInput,
  DeleteAccountOptions,
  UpdateAccountInput,
} from '../domain/account/accountService';
import type { Account } from '../types/account';
import type { ExportData } from '../types/adapter';
import { useAccountStore } from './useAccountStore';
import { useCategoryStore } from './useCategoryStore';
import { useLedgerStore } from './useLedgerStore';
import { usePreferenceStore } from './usePreferenceStore';
import { useSyncStore } from './useSyncStore';
import { useThemeStore } from './useThemeStore';
import { markPerf, measurePerfAsync } from '../utils/perfMonitor';

export interface ReloadDomainStoresOptions {
  includeSettings?: boolean;
  syncPlugins?: boolean;
  runAutoRepay?: boolean;
}

export async function runAutoRepayAndRefresh(): Promise<number> {
  await useLedgerStore.getState().postDuePlannedTransactions?.();
  const created = await useAccountStore.getState().runAutoRepay();
  if (created > 0) {
    await useLedgerStore.getState().loadTransactions();
  }
  return created;
}

export async function createAccountAndRefresh(input: CreateAccountInput): Promise<Account> {
  const acct = await useAccountStore.getState().createAccount(input);
  const created = input.autoRepay ? await useAccountStore.getState().runAutoRepay() : 0;
  if ((input.initialBalance && input.initialBalance !== 0) || created > 0) {
    await useLedgerStore.getState().loadTransactions();
  }
  return acct;
}

export async function updateAccountAndRefresh(
  id: string,
  patch: UpdateAccountInput
): Promise<Account> {
  const acct = await useAccountStore.getState().updateAccount(id, patch);
  const created = patch.autoRepay ? await useAccountStore.getState().runAutoRepay() : 0;
  if (created > 0) {
    await useLedgerStore.getState().loadTransactions();
  } else {
    await useLedgerStore.getState().loadSettlementSummary();
  }
  return acct;
}

export async function deleteAccountAndRefresh(
  id: string,
  options?: DeleteAccountOptions
): Promise<void> {
  await useAccountStore.getState().deleteAccount(id, options);
  await useLedgerStore.getState().loadTransactions();
}

export async function toggleAccountIncludeInNetWorthAndRefresh(
  id: string,
  includeInNetWorth: boolean
): Promise<void> {
  await useAccountStore.getState().updateAccount(id, { includeInNetWorth });
  await useLedgerStore.getState().loadSettlementSummary();
}

export async function toggleAccountAutoRepayAndRefresh(
  id: string,
  autoRepay: boolean
): Promise<void> {
  await useAccountStore.getState().updateAccount(id, { autoRepay });
  if (autoRepay) {
    const created = await useAccountStore.getState().runAutoRepay();
    if (created > 0) {
      await useLedgerStore.getState().loadTransactions();
    }
  }
}

export async function clearAllDataAndRefresh(): Promise<void> {
  await useSyncStore.getState().clearAllData();
  usePreferenceStore.getState().resetPreferences();
  await reloadAllDomainStores({ includeSettings: true, syncPlugins: true });
}

export async function restoreBackupAndRefresh(data: ExportData): Promise<void> {
  await useSyncStore.getState().restoreBackup(data);
  await reloadAllDomainStores({ includeSettings: true, syncPlugins: true });
}

export async function reloadAllDomainStores(
  options: ReloadDomainStoresOptions = {}
): Promise<void> {
  const {
    includeSettings = true,
    syncPlugins = false,
    runAutoRepay = false,
  } = options;

  const baseTasks: Promise<unknown>[] = [
    useAccountStore.getState().loadAccounts(),
    useCategoryStore.getState().loadCategories(),
  ];
  if (includeSettings) {
    baseTasks.push(
      useThemeStore.getState().loadThemeFromDB(),
      usePreferenceStore.getState().loadPreferencesFromDB()
    );
  }
  await Promise.all(baseTasks);
  await useLedgerStore.getState().loadTransactions();

  if (syncPlugins) {
    await pluginManager.syncPluginsFromSettings();
    pluginManager.emitHostEvent('data:imported');
  }

  if (runAutoRepay) {
    await runAutoRepayAndRefresh();
  }
}

export async function bootstrapApp(): Promise<void> {
  markPerf('boot.start');
  await measurePerfAsync('boot.reloadStores', () =>
    reloadAllDomainStores({
      includeSettings: true,
      syncPlugins: false,
      runAutoRepay: false,
    })
  );
  markPerf('boot.storesReady');
  await Promise.all([
    measurePerfAsync('boot.plugins', () => pluginManager.init()),
    measurePerfAsync('boot.autoRepay', () => runAutoRepayAndRefresh()),
  ]);
  markPerf('boot.settled');
}
