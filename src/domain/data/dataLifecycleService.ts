import { STORES } from '../../core/db/schema';
import type { TransactionRepository } from '../../core/repositories/TransactionRepository';
import type { AccountRepository } from '../../core/repositories/AccountRepository';
import type { CategoryRepository } from '../../core/repositories/CategoryRepository';
import type { SeedService } from '../bootstrap/seedService';
import { exportTransactionsToCsv } from '../import-export/csvMapper';
import { areValuesCanonicallyEqual } from '../sync/diffMerger';
import { normalizeDataIds } from './idNormalizer';
import type {
  AdapterResolver,
  DataAdapter,
  ExportData,
  ExportOptions,
  StoredEntity,
  TransactionAdapter,
} from '../../types/adapter';
import type { Account } from '../../types/account';
import type { Category } from '../../types/category';
import type { Transaction } from '../../types/transaction';

const SNAPSHOT_VERSION = '4.0.0';
const NORMALIZATION_MARKER_KEY = 'schema_normalized_v1';

export const LOCAL_ONLY_SETTING_KEYS = new Set<string>([
  'webdav_config',
  'webdav_sync_base',
  'webdav_sync_rollback_snapshots',
  NORMALIZATION_MARKER_KEY,
]);

function filterActive<T extends StoredEntity>(
  items: T[],
  includeTombstones?: boolean
): T[] {
  return includeTombstones ? items : items.filter((item) => !item.deletedAt);
}

function toSettingsEntities(
  map: Record<string, unknown> | undefined,
  now: string
): StoredEntity[] {
  if (!map) return [];
  return Object.entries(map).map(([k, v]) => {
    const obj =
      typeof v === 'object' && v !== null
        ? (v as Record<string, unknown>)
        : {};
    return {
      createdAt: now,
      updatedAt: now,
      ...obj,
      id: k,
    } as StoredEntity;
  });
}

export interface DataLifecycleDeps {
  adapterResolver?: AdapterResolver;
  ensureReady?: () => Promise<void>;
  txRepo?: TransactionRepository;
  acctRepo?: AccountRepository;
  catRepo?: CategoryRepository;
  seedService?: SeedService;
  onDataImported?: () => void;
  resetActivePlugins?: () => Promise<void>;
}

export class DataLifecycleService {
  private deps: DataLifecycleDeps;

  constructor(deps: AdapterResolver | DataLifecycleDeps = {}) {
    if (typeof deps === 'function' || ('id' in deps && 'getAll' in deps)) {
      this.deps = { adapterResolver: deps };
    } else {
      this.deps = deps;
    }
  }

  private get adapter(): DataAdapter {
    const resolved =
      typeof this.deps.adapterResolver === 'function'
        ? this.deps.adapterResolver()
        : this.deps.adapterResolver;
    if (!resolved) {
      throw new Error('DataLifecycleService adapter is not configured.');
    }
    return resolved;
  }

  async exportData(options?: ExportOptions): Promise<ExportData> {
    if (this.deps.ensureReady) {
      await this.deps.ensureReady();
    }
    const exportStores = [
      STORES.TRANSACTIONS,
      STORES.ACCOUNTS,
      STORES.CATEGORIES,
      STORES.SETTINGS,
      STORES.PLUGIN_DATA,
      STORES.PLUGIN_SETTINGS,
    ];
    const [
      rawTxs,
      rawAccts,
      rawCats,
      settingsList,
      rawPluginData,
      pluginSettingsList,
    ] = await this.adapter.runInTransaction(exportStores, async (tx) => {
      const txs = await tx.getAll<Transaction>(STORES.TRANSACTIONS);
      const accts = await tx.getAll<Account>(STORES.ACCOUNTS);
      const cats = await tx.getAll<Category>(STORES.CATEGORIES);
      const settingsRows = await tx.getAll<StoredEntity>(STORES.SETTINGS);
      const pluginDataRows = await tx.getAll<StoredEntity>(STORES.PLUGIN_DATA);
      const pluginSettingRows = await tx.getAll<StoredEntity>(STORES.PLUGIN_SETTINGS);
      return [txs, accts, cats, settingsRows, pluginDataRows, pluginSettingRows] as const;
    });

    const includeTombstones = options?.includeTombstones;
    const includeLocalSettings = options?.includeLocalSettings;
    const transactions = filterActive(rawTxs, includeTombstones);
    const accounts = filterActive(rawAccts, includeTombstones);
    const categories = filterActive(rawCats, includeTombstones);
    const pluginData = filterActive(rawPluginData, includeTombstones);

    const settings: Record<string, unknown> = {};
    for (const s of settingsList) {
      if (!s.id || s.deletedAt) continue;
      if (!includeLocalSettings && LOCAL_ONLY_SETTING_KEYS.has(s.id)) continue;
      settings[s.id] = s;
    }

    const pluginSettings: Record<string, unknown> = {};
    for (const s of pluginSettingsList) {
      if (s.id && !s.deletedAt) pluginSettings[s.id] = s;
    }

    return {
      version: SNAPSHOT_VERSION,
      exportedAt: new Date().toISOString(),
      transactions,
      accounts,
      categories,
      settings,
      plugins: {
        data: pluginData,
        settings: pluginSettings,
      },
    };
  }

  async restoreData(data: ExportData): Promise<void> {
    if (this.deps.ensureReady) {
      await this.deps.ensureReady();
    }
    const now = new Date().toISOString();

    await this.adapter.replaceAll({
      [STORES.TRANSACTIONS]: (data.transactions || []) as StoredEntity[],
      [STORES.ACCOUNTS]: (data.accounts || []) as StoredEntity[],
      [STORES.CATEGORIES]: (data.categories || []) as StoredEntity[],
      [STORES.SETTINGS]: toSettingsEntities(data.settings, now),
      [STORES.PLUGIN_DATA]: (data.plugins?.data as StoredEntity[]) || [],
      [STORES.PLUGIN_SETTINGS]: toSettingsEntities(data.plugins?.settings, now),
    });
  }

  private async reconcileEntityStore(
    tx: TransactionAdapter,
    storeName: string,
    targetList: StoredEntity[],
    ignoredIds?: Set<string>
  ): Promise<{ writtenCount: number; removedCount: number }> {
    const currentList = await tx.getAll<StoredEntity>(storeName);
    const currentMap = new Map(currentList.map((item) => [item.id, item]));
    const targetIds = new Set<string>();
    let writtenCount = 0;
    let removedCount = 0;

    const ops: Promise<void>[] = [];
    for (const target of targetList) {
      if (ignoredIds?.has(target.id)) continue;
      targetIds.add(target.id);
      const existing = currentMap.get(target.id);
      if (!existing || !areValuesCanonicallyEqual(existing, target)) {
        ops.push(tx.put(storeName, target));
        writtenCount++;
      }
    }

    for (const existingId of currentMap.keys()) {
      if (ignoredIds?.has(existingId)) continue;
      if (!targetIds.has(existingId)) {
        ops.push(tx.remove(storeName, existingId));
        removedCount++;
      }
    }

    if (ops.length > 0) {
      await Promise.all(ops);
    }

    return { writtenCount, removedCount };
  }

  async normalizeStoredIdsIfNeeded(): Promise<boolean> {
    const marker = await this.adapter.get<StoredEntity & { done?: boolean }>(
      STORES.SETTINGS,
      NORMALIZATION_MARKER_KEY
    );
    if (marker?.done) {
      return false;
    }

    const targetStores = [
      STORES.TRANSACTIONS,
      STORES.ACCOUNTS,
      STORES.CATEGORIES,
      STORES.PLUGIN_DATA,
      STORES.SETTINGS,
    ];

    return this.adapter.runInTransaction(targetStores, async (tx) => {
      const [transactions, accounts, categories, pluginData] = await Promise.all([
        tx.getAll<Transaction>(STORES.TRANSACTIONS),
        tx.getAll<Account>(STORES.ACCOUNTS),
        tx.getAll<Category>(STORES.CATEGORIES),
        tx.getAll<StoredEntity>(STORES.PLUGIN_DATA),
      ]);

      const { data: normalized, changed } = normalizeDataIds({
        version: SNAPSHOT_VERSION,
        exportedAt: '',
        transactions,
        accounts,
        categories,
        settings: {},
        plugins: {
          data: pluginData,
          settings: {},
        },
      });

      const now = new Date().toISOString();
      const markNormalized = () =>
        tx.put(STORES.SETTINGS, {
          id: NORMALIZATION_MARKER_KEY,
          done: true,
          createdAt: now,
          updatedAt: now,
        } as StoredEntity);

      if (!changed) {
        await markNormalized();
        return false;
      }

      await this.reconcileEntityStore(
        tx,
        STORES.TRANSACTIONS,
        normalized.transactions as StoredEntity[]
      );
      await this.reconcileEntityStore(
        tx,
        STORES.ACCOUNTS,
        normalized.accounts as StoredEntity[]
      );
      await this.reconcileEntityStore(
        tx,
        STORES.CATEGORIES,
        normalized.categories as StoredEntity[]
      );
      await this.reconcileEntityStore(
        tx,
        STORES.PLUGIN_DATA,
        (normalized.plugins?.data as StoredEntity[]) || []
      );
      const existingBase = await tx.get<StoredEntity & Record<string, unknown>>(
        STORES.SETTINGS,
        'webdav_sync_base'
      );
      const hasValidV2Base =
        Boolean(existingBase) &&
        existingBase?.version === 2 &&
        typeof existingBase?.shardHashes === 'object' &&
        existingBase?.shardHashes !== null &&
        typeof existingBase?.snapshot === 'object' &&
        existingBase?.snapshot !== null;
      if (existingBase && !hasValidV2Base) {
        await tx.remove(STORES.SETTINGS, 'webdav_sync_base');
      }
      await markNormalized();
      return true;
    });
  }

  async applySyncChanges(
    data: ExportData,
    options?: { preserveSettingKeys?: Set<string> }
  ): Promise<{ writtenCount: number; removedCount: number }> {
    if (this.deps.ensureReady) {
      await this.deps.ensureReady();
    }
    const now = new Date().toISOString();
    const preserveSettingKeys = options?.preserveSettingKeys;
    const syncStores = [
      STORES.TRANSACTIONS,
      STORES.ACCOUNTS,
      STORES.CATEGORIES,
      STORES.SETTINGS,
      STORES.PLUGIN_DATA,
      STORES.PLUGIN_SETTINGS,
    ];

    let writtenCount = 0;
    let removedCount = 0;

    await this.adapter.runInTransaction(syncStores, async (tx) => {
      const results = [
        await this.reconcileEntityStore(
          tx,
          STORES.TRANSACTIONS,
          (data.transactions || []) as StoredEntity[]
        ),
        await this.reconcileEntityStore(
          tx,
          STORES.ACCOUNTS,
          (data.accounts || []) as StoredEntity[]
        ),
        await this.reconcileEntityStore(
          tx,
          STORES.CATEGORIES,
          (data.categories || []) as StoredEntity[]
        ),
        await this.reconcileEntityStore(
          tx,
          STORES.SETTINGS,
          toSettingsEntities(data.settings, now),
          preserveSettingKeys
        ),
        await this.reconcileEntityStore(
          tx,
          STORES.PLUGIN_DATA,
          (data.plugins?.data as StoredEntity[]) || []
        ),
        await this.reconcileEntityStore(
          tx,
          STORES.PLUGIN_SETTINGS,
          toSettingsEntities(data.plugins?.settings, now)
        ),
      ];
      for (const r of results) {
        writtenCount += r.writtenCount;
        removedCount += r.removedCount;
      }
    });

    return { writtenCount, removedCount };
  }

  async restoreBackup(data: ExportData): Promise<void> {
    if (!Array.isArray(data.transactions) || !Array.isArray(data.accounts)) {
      throw new Error('无效的备份文件结构');
    }
    if (this.deps.ensureReady) {
      await this.deps.ensureReady();
    }
    const { data: normalized } = normalizeDataIds(data);
    const cleanedSettings: Record<string, unknown> = {};
    if (normalized.settings) {
      for (const [k, v] of Object.entries(normalized.settings)) {
        if (!LOCAL_ONLY_SETTING_KEYS.has(k)) {
          cleanedSettings[k] = v;
        }
      }
    }
    const now = new Date().toISOString();
    const restoreStores = [
      STORES.TRANSACTIONS,
      STORES.ACCOUNTS,
      STORES.CATEGORIES,
      STORES.SETTINGS,
      STORES.PLUGIN_DATA,
      STORES.PLUGIN_SETTINGS,
    ];
    await this.adapter.runInTransaction(restoreStores, async (tx) => {
      const existingSettings = await tx.getAll<StoredEntity>(STORES.SETTINGS);
      const preservedLocalSettings = existingSettings.filter(
        (item) => item.id === 'webdav_config' || item.id === 'webdav_sync_rollback_snapshots'
      );

      await tx.clearStore(STORES.TRANSACTIONS);
      for (const item of (normalized.transactions || []) as StoredEntity[]) {
        await tx.put(STORES.TRANSACTIONS, item);
      }

      await tx.clearStore(STORES.ACCOUNTS);
      for (const item of (normalized.accounts || []) as StoredEntity[]) {
        await tx.put(STORES.ACCOUNTS, item);
      }

      await tx.clearStore(STORES.CATEGORIES);
      for (const item of (normalized.categories || []) as StoredEntity[]) {
        await tx.put(STORES.CATEGORIES, item);
      }

      await tx.clearStore(STORES.SETTINGS);
      for (const item of toSettingsEntities(cleanedSettings, now)) {
        await tx.put(STORES.SETTINGS, item);
      }
      for (const preserved of preservedLocalSettings) {
        await tx.put(STORES.SETTINGS, preserved);
      }
      await tx.put(STORES.SETTINGS, {
        id: NORMALIZATION_MARKER_KEY,
        done: true,
        createdAt: now,
        updatedAt: now,
      } as StoredEntity);

      await tx.clearStore(STORES.PLUGIN_DATA);
      for (const item of (normalized.plugins?.data as StoredEntity[]) || []) {
        await tx.put(STORES.PLUGIN_DATA, item);
      }

      await tx.clearStore(STORES.PLUGIN_SETTINGS);
      for (const item of toSettingsEntities(normalized.plugins?.settings, now)) {
        await tx.put(STORES.PLUGIN_SETTINGS, item);
      }
    });
    this.deps.onDataImported?.();
  }

  async exportCsvRange(params: {
    start: string | null;
    end: string | null;
  }): Promise<{ csvContent: string; exportedCount: number }> {
    if (this.deps.ensureReady) {
      await this.deps.ensureReady();
    }
    if (!this.deps.txRepo || !this.deps.catRepo || !this.deps.acctRepo) {
      throw new Error('DataLifecycleService repositories are not configured.');
    }

    const [txs, cats, accts] = await Promise.all([
      this.deps.txRepo.findAll({ orderBy: 'date', orderDirection: 'desc' }),
      this.deps.catRepo.findAll(),
      this.deps.acctRepo.findAll(),
    ]);

    const { start, end } = params;
    const filtered = txs.filter((t) => {
      if (start && t.date < start) return false;
      if (end && t.date > end) return false;
      return true;
    });

    return {
      csvContent: exportTransactionsToCsv(filtered, cats, accts),
      exportedCount: filtered.length,
    };
  }

  async clearAllData(): Promise<void> {
    if (this.deps.ensureReady) {
      await this.deps.ensureReady();
    }
    await this.adapter.clearAll();
    if (this.deps.seedService) {
      await this.deps.seedService.ensureSeeded();
    }
    if (this.deps.resetActivePlugins) {
      await this.deps.resetActivePlugins();
    }
  }
}
