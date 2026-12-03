import { pluginManager } from '../core/plugin/PluginManager';
import { useAccountStore } from './useAccountStore';
import { useCategoryStore } from './useCategoryStore';
import { useLedgerStore } from './useLedgerStore';
import { usePreferenceStore } from './usePreferenceStore';
import { useThemeStore } from './useThemeStore';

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
  await reloadAllDomainStores({
    includeSettings: true,
    syncPlugins: false,
    runAutoRepay: false,
  });
  await Promise.all([pluginManager.init(), runAutoRepayAndRefresh()]);
}
