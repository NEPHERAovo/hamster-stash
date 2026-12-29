export const DB_NAME_PRODUCTION = 'hamsterStash_db';
export const DB_NAME_SANDBOX = 'hamsterStash_sandbox_db';
export const VAULT_DB_NAME_PRODUCTION = 'hamsterstash_vault';
export const VAULT_DB_NAME_SANDBOX = 'hamsterstash_vault_sandbox';
export const SANDBOX_STORAGE_PREFIX = 'sandbox:';

export const isSandboxModeActive = (): boolean => {
  if (typeof window === 'undefined') return false;
  try {
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('sandbox') === 'true' || urlParams.get('debug') === 'true') {
      return true;
    }
    return localStorage.getItem('hamsterstash_sandbox_mode') === 'true';
  } catch {
    return false;
  }
};

export const getActiveDbName = (): string => {
  return isSandboxModeActive() ? DB_NAME_SANDBOX : DB_NAME_PRODUCTION;
};

export const getActiveVaultDbName = (): string => {
  return isSandboxModeActive() ? VAULT_DB_NAME_SANDBOX : VAULT_DB_NAME_PRODUCTION;
};

export const getScopedStorageKey = (key: string): string => {
  return isSandboxModeActive() ? `${SANDBOX_STORAGE_PREFIX}${key}` : key;
};

export const setSandboxMode = (active: boolean): void => {
  if (typeof window === 'undefined') return;
  if (active) {
    localStorage.setItem('hamsterstash_sandbox_mode', 'true');
  } else {
    localStorage.removeItem('hamsterstash_sandbox_mode');
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('sandbox');
      url.searchParams.delete('debug');
      window.history.replaceState({}, '', url.pathname + url.search);
    } catch {
      void 0;
    }
  }
  window.location.reload();
};

export const resetSandboxData = async (): Promise<void> => {
  if (typeof window === 'undefined') return;
  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(SANDBOX_STORAGE_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      localStorage.removeItem(key);
    }
  } catch {
    void 0;
  }
  const { deleteDB } = await import('idb');
  await Promise.all([deleteDB(DB_NAME_SANDBOX), deleteDB(VAULT_DB_NAME_SANDBOX)]);
  window.location.reload();
};

export const DB_NAME = DB_NAME_PRODUCTION;
export const DB_VERSION = 2;

export const STORES = {
  TRANSACTIONS: 'transactions',
  ACCOUNTS: 'accounts',
  CATEGORIES: 'categories',
  SETTINGS: 'settings',
  PLUGIN_DATA: 'plugin_data',
  PLUGIN_SETTINGS: 'plugin_settings',
  ATTACHMENTS: 'attachments',
  ROLLBACK_SNAPSHOTS: 'rollback_snapshots',
} as const;

export type StoreName = (typeof STORES)[keyof typeof STORES];
