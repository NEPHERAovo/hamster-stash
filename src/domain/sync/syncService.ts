import type { AttachmentRecord, AttachmentStore } from '../../core/attachments/attachmentStore';
import type { SettingsService } from '../settings/settingsService';
import {
  LOCAL_ONLY_SETTING_KEYS,
  type DataLifecycleService,
} from '../data/dataLifecycleService';
import { normalizeDataIds } from '../data/idNormalizer';
import { webdavClient, type WebDavConfig } from './webdavClient';
import {
  createSyncEncryptionMeta,
  decryptEnvelopeWithKey,
  encryptTextWithKey,
  isEncryptedEnvelope,
  verifyAndDeriveSyncKey,
  type SyncEncryptionMeta,
} from './syncCrypto';
import { wrapLocalSecret, unwrapLocalSecret } from '../../utils/credentialVault';
import {
  areValuesCanonicallyEqual,
  buildThreeWaySyncPlan,
  resolveSyncPlan,
  type DiffStats,
  type SyncDiffPlan,
  type SyncResolutionChoice,
} from './diffMerger';
import {
  assembleExportDataFromShards,
  extractCachedShardsFromExport,
  isValidSyncManifest,
  serializeExportDataToShards,
  SYNC_MANIFEST_FILE,
  SYNC_MANIFEST_VERSION,
  SYNC_META_FILE,
  SYNC_SETTINGS_FILE,
  type MetaShard,
  type SerializedSyncShards,
  type SettingsShard,
  type SyncManifest,
} from './syncShards';
import type { ExportData, StoredEntity } from '../../types/adapter';
import type { Transaction } from '../../types/transaction';
import { getLogicalSyncDay, type ConfigType } from '../../utils/date';

export {
  SYNC_MANIFEST_FILE,
  SYNC_MANIFEST_VERSION,
  SYNC_META_FILE,
  SYNC_SETTINGS_FILE,
} from './syncShards';

export const SYNC_DAY_CUTOFF_HOUR = 6;
export const SYNC_BASE_SETTING_ID = 'webdav_sync_base';
export const SYNC_ROLLBACK_SNAPSHOTS_SETTING_ID = 'webdav_sync_rollback_snapshots';
export const MAX_ROLLBACK_SNAPSHOTS = 3;
export const SYNC_DECRYPT_TOOL_FILE = 'decrypt.html';

export interface WebDavSettingRecord extends StoredEntity {
  id: 'webdav_config';
  config: WebDavConfig;
  lastSyncAt?: string;
  autoSyncDaily?: boolean;
  syncAttachments?: boolean;
  uploadedAttachmentIds?: string[];
  encryptionEnabled?: boolean;
  encryptionPassphrase?: string;
  uploadedDecryptHtml?: boolean;
}

export interface SyncBaseRecord extends StoredEntity {
  id: typeof SYNC_BASE_SETTING_ID;
  version: typeof SYNC_MANIFEST_VERSION;
  shardHashes: Record<string, string>;
  snapshot: ExportData;
}

export interface SyncRollbackSnapshotSummary {
  id: string;
  createdAt: string;
  transactionCount: number;
  accountCount: number;
}

export interface SyncRollbackSnapshotEntry extends SyncRollbackSnapshotSummary {
  snapshot: ExportData;
}

export interface SyncRollbackSnapshotsRecord extends StoredEntity {
  id: typeof SYNC_ROLLBACK_SNAPSHOTS_SETTING_ID;
  entries: SyncRollbackSnapshotEntry[];
}

export interface AutoSyncRunResult {
  ran: boolean;
  success?: boolean;
  changedLocal?: boolean;
  needsReview?: boolean;
  reviewCount?: number;
  uploadedAttachments?: number;
  message?: string;
  error?: string;
}

export interface WebDavSyncPrepareResult {
  status: 'up_to_date' | 'synced' | 'first_backup' | 'needs_review';
  message: string;
  stats?: DiffStats;
  uploadedAttachments?: number;
  plan?: SyncDiffPlan;
  config?: WebDavConfig;
  syncAttachments?: boolean;
}

export interface WebDavSyncCommitResult {
  success: boolean;
  changedLocal: boolean;
  changedRemote: boolean;
  message: string;
  stats: DiffStats;
  uploadedAttachments: number;
}

export interface SyncServiceDeps {
  ensureReady?: () => Promise<void>;
  settingsService?: SettingsService;
  dataLifecycleService?: DataLifecycleService;
  attachmentStore?: AttachmentStore;
  onDataImported?: () => void;
}

export function stripInlineVoucherPayloads(data: ExportData): ExportData {
  return {
    ...data,
    transactions: (data.transactions || []).map((tx: Transaction) => {
      if (!tx.voucher?.fileUrl) return tx;
      const voucherCopy = { ...tx.voucher };
      delete voucherCopy.fileUrl;
      return { ...tx, voucher: voucherCopy };
    }),
  };
}

export function sanitizeSyncPayload(data: ExportData): ExportData {
  const withoutVouchers = stripInlineVoucherPayloads(data);
  const cleanSettings: Record<string, unknown> = {};
  if (withoutVouchers.settings) {
    for (const [k, v] of Object.entries(withoutVouchers.settings)) {
      if (!LOCAL_ONLY_SETTING_KEYS.has(k)) cleanSettings[k] = v;
    }
  }
  return { ...withoutVouchers, settings: cleanSettings };
}

export class SyncService {
  private deps: SyncServiceDeps;
  private pendingAutoSync: Promise<AutoSyncRunResult> | null = null;
  private syncLockQueue: Promise<void> = Promise.resolve();
  private pendingReviewPlan: {
    plan: SyncDiffPlan;
    config: WebDavConfig;
    syncAttachments: boolean;
    preparedLocalHashes?: Record<string, string>;
    remoteShardHashes?: Record<string, string>;
    forceUploadRemote?: boolean;
    encryptionEnabled?: boolean;
    encryptionPassphrase?: string;
    remoteEncryptionMeta?: SyncEncryptionMeta;
  } | null = null;
  private autoSyncReviewSuppressedForSession = false;
  private pendingReviewListeners = new Set<() => void>();

  private setPendingReviewPlan(next: typeof this.pendingReviewPlan): void {
    this.pendingReviewPlan = next;
    for (const listener of this.pendingReviewListeners) {
      listener();
    }
  }

  private runWithSyncLock<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.syncLockQueue.then(fn, fn);
    this.syncLockQueue = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  constructor(deps: SyncServiceDeps = {}) {
    this.deps = deps;
  }

  configure(deps: SyncServiceDeps): void {
    this.deps = { ...this.deps, ...deps };
  }

  private get settingsService(): SettingsService {
    if (!this.deps.settingsService) throw new Error('SyncService settingsService is not configured.');
    return this.deps.settingsService;
  }

  private get dataLifecycleService(): DataLifecycleService {
    if (!this.deps.dataLifecycleService) throw new Error('SyncService dataLifecycleService is not configured.');
    return this.deps.dataLifecycleService;
  }

  private async ensureReady(): Promise<void> {
    if (this.deps.ensureReady) await this.deps.ensureReady();
  }

  getPendingReview(): {
    plan: SyncDiffPlan;
    config: WebDavConfig;
    syncAttachments: boolean;
  } | null {
    if (!this.pendingReviewPlan) return null;
    const { plan, config, syncAttachments } = this.pendingReviewPlan;
    return { plan, config, syncAttachments };
  }

  getPendingReviewCount(): number {
    if (!this.pendingReviewPlan) return 0;
    const { plan } = this.pendingReviewPlan;
    return plan.conflictItems.length + plan.incomingItems.length;
  }

  subscribePendingReview(listener: () => void): () => void {
    this.pendingReviewListeners.add(listener);
    return () => {
      this.pendingReviewListeners.delete(listener);
    };
  }

  clearPendingReview(): void {
    this.setPendingReviewPlan(null);
  }

  async getWebDavConfig(): Promise<{
    config: WebDavConfig | null;
    lastSyncAt?: string;
    autoSyncDaily: boolean;
    syncAttachments: boolean;
    uploadedAttachmentIds: string[];
    encryptionEnabled: boolean;
    encryptionPassphrase: string;
    uploadedDecryptHtml: boolean;
  }> {
    await this.ensureReady();
    try {
      const record = await this.settingsService.getSetting<WebDavSettingRecord>('webdav_config');
      if (record?.config) {
        const [password, encryptionPassphrase] = await Promise.all([
          unwrapLocalSecret(record.config.password || ''),
          unwrapLocalSecret(record.encryptionPassphrase || ''),
        ]);
        return {
          config: { ...record.config, password },
          lastSyncAt: record.lastSyncAt,
          autoSyncDaily: Boolean(record.autoSyncDaily),
          syncAttachments: Boolean(record.syncAttachments),
          uploadedAttachmentIds: Array.isArray(record.uploadedAttachmentIds)
            ? record.uploadedAttachmentIds
            : [],
          encryptionEnabled: Boolean(record.encryptionEnabled),
          encryptionPassphrase,
          uploadedDecryptHtml: Boolean(record.uploadedDecryptHtml),
        };
      }
    } catch {
      void 0;
    }
    return {
      config: null,
      autoSyncDaily: false,
      syncAttachments: false,
      uploadedAttachmentIds: [],
      encryptionEnabled: false,
      encryptionPassphrase: '',
      uploadedDecryptHtml: false,
    };
  }

  private async upsertWebDavSetting(
    patch: Partial<Omit<WebDavSettingRecord, 'id' | 'createdAt' | 'updatedAt'>>
  ): Promise<void> {
    await this.ensureReady();
    const existing = await this.settingsService.getSetting<WebDavSettingRecord>('webdav_config');
    if (existing) {
      await this.settingsService.patchSetting<WebDavSettingRecord>('webdav_config', patch);
      return;
    }
    await this.settingsService.saveSetting<WebDavSettingRecord>('webdav_config', {
      config: { url: '', username: '', password: '' },
      autoSyncDaily: false,
      syncAttachments: false,
      uploadedAttachmentIds: [],
      encryptionEnabled: false,
      uploadedDecryptHtml: false,
      ...patch,
    });
  }

  async saveWebDavConfig(
    config: WebDavConfig,
    options?: {
      autoSyncDaily?: boolean;
      syncAttachments?: boolean;
      encryptionEnabled?: boolean;
      encryptionPassphrase?: string;
    }
  ): Promise<void> {
    const wrappedPassword = await wrapLocalSecret(config.password || '');
    const wrappedPassphrase =
      options?.encryptionPassphrase !== undefined
        ? await wrapLocalSecret(options.encryptionPassphrase)
        : undefined;

    await this.upsertWebDavSetting({
      config: { ...config, password: wrappedPassword },
      ...(options?.autoSyncDaily !== undefined ? { autoSyncDaily: options.autoSyncDaily } : {}),
      ...(options?.syncAttachments !== undefined ? { syncAttachments: options.syncAttachments } : {}),
      ...(options?.encryptionEnabled !== undefined
        ? { encryptionEnabled: options.encryptionEnabled }
        : {}),
      ...(wrappedPassphrase !== undefined ? { encryptionPassphrase: wrappedPassphrase } : {}),
    });
  }

  async setEncryptionConfig(enabled: boolean, passphrase?: string): Promise<void> {
    const wrappedPassphrase =
      passphrase !== undefined ? await wrapLocalSecret(passphrase) : undefined;
    await this.upsertWebDavSetting({
      encryptionEnabled: enabled,
      ...(wrappedPassphrase !== undefined ? { encryptionPassphrase: wrappedPassphrase } : {}),
    });
  }

  async clearStoredSecrets(): Promise<void> {
    await this.ensureReady();
    const existing = await this.settingsService.getSetting<WebDavSettingRecord>('webdav_config');
    if (!existing) return;
    await this.settingsService.patchSetting<WebDavSettingRecord>('webdav_config', {
      config: { ...existing.config, password: '' },
      encryptionEnabled: false,
      encryptionPassphrase: '',
    });
  }

  async setAutoSyncDaily(enabled: boolean): Promise<void> {
    await this.upsertWebDavSetting({ autoSyncDaily: enabled });
  }

  async setSyncAttachments(enabled: boolean): Promise<void> {
    await this.upsertWebDavSetting({ syncAttachments: enabled });
  }

  shouldRunDailyAutoSync(
    config: WebDavConfig | null,
    autoSyncDaily: boolean,
    lastSyncAt?: string,
    now: ConfigType = new Date()
  ): boolean {
    if (!autoSyncDaily || !config?.url.trim() || !config.username.trim() || !config.password.trim()) {
      return false;
    }
    if (!lastSyncAt) return true;
    const currentLogicalDay =
      typeof now === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(now)
        ? now
        : getLogicalSyncDay(now, SYNC_DAY_CUTOFF_HOUR);
    return getLogicalSyncDay(lastSyncAt, SYNC_DAY_CUTOFF_HOUR) !== currentLogicalDay;
  }

  async runAutoSyncIfNeeded(callbacks?: { onStart?: () => void }): Promise<AutoSyncRunResult> {
    if (this.autoSyncReviewSuppressedForSession) return { ran: false };
    if (this.pendingAutoSync) return this.pendingAutoSync;

    this.pendingAutoSync = (async () => {
      try {
        const { config, lastSyncAt, autoSyncDaily } = await this.getWebDavConfig();
        if (!this.shouldRunDailyAutoSync(config, autoSyncDaily, lastSyncAt)) return { ran: false };
        callbacks?.onStart?.();
        const prep = await this.prepareWebDavSync(config!);
        if (prep.status === 'needs_review' && prep.plan) {
          this.autoSyncReviewSuppressedForSession = true;
          return {
            ran: true,
            success: true,
            needsReview: true,
            reviewCount: prep.plan.incomingItems.length + prep.plan.conflictItems.length,
            message: prep.message,
          };
        }
        const localChanges = prep.stats
          ? prep.stats.addedLocal + prep.stats.updatedLocal + prep.stats.deletedLocal
          : 0;
        return {
          ran: true,
          success: true,
          changedLocal: localChanges > 0,
          uploadedAttachments: prep.uploadedAttachments || 0,
          message: prep.message,
        };
      } catch (err) {
        return {
          ran: true,
          success: false,
          error: err instanceof Error ? err.message : '自动同步失败',
        };
      } finally {
        this.pendingAutoSync = null;
      }
    })();

    return this.pendingAutoSync;
  }

  async recordSyncMetadata(patch: {
    lastSyncAt?: string;
    uploadedAttachmentIds?: string[];
    uploadedDecryptHtml?: boolean;
  }): Promise<void> {
    try {
      await this.settingsService.patchSetting<WebDavSettingRecord>('webdav_config', patch);
    } catch {
      void 0;
    }
  }

  private async ensureDecryptHtmlUploaded(
    config: WebDavConfig,
    alreadyUploaded: boolean
  ): Promise<boolean> {
    if (alreadyUploaded) return true;
    try {
      if (await webdavClient.fileExists(config, SYNC_DECRYPT_TOOL_FILE)) {
        return true;
      }
      if (typeof fetch !== 'function' || typeof window === 'undefined') {
        return false;
      }
      const resp = await fetch(`/${SYNC_DECRYPT_TOOL_FILE}`);
      if (!resp.ok) return false;
      const html = await resp.text();
      if (!html.includes('HamsterStash')) return false;
      await webdavClient.putFile(config, SYNC_DECRYPT_TOOL_FILE, html);
      return true;
    } catch {
      return false;
    }
  }

  private async getRollbackSnapshotEntries(): Promise<SyncRollbackSnapshotEntry[]> {
    try {
      const record = await this.settingsService.getSetting<SyncRollbackSnapshotsRecord>(
        SYNC_ROLLBACK_SNAPSHOTS_SETTING_ID
      );
      if (record && Array.isArray(record.entries)) {
        return record.entries;
      }
    } catch {
      void 0;
    }
    return [];
  }

  private async savePreSyncRollbackSnapshot(localSnapshot: ExportData, nowIso: string): Promise<void> {
    const cleanSnapshot = sanitizeSyncPayload(localSnapshot);
    const activeTxCount = (cleanSnapshot.transactions || []).filter(
      (t) => !(t as StoredEntity).deletedAt
    ).length;
    const activeAcctCount = (cleanSnapshot.accounts || []).filter(
      (a) => !(a as StoredEntity).deletedAt
    ).length;

    const existing = await this.getRollbackSnapshotEntries();
    const entry: SyncRollbackSnapshotEntry = {
      id: `snap_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      createdAt: nowIso,
      transactionCount: activeTxCount,
      accountCount: activeAcctCount,
      snapshot: cleanSnapshot,
    };

    const nextEntries = [entry, ...existing].slice(0, MAX_ROLLBACK_SNAPSHOTS);
    await this.settingsService.saveSetting<SyncRollbackSnapshotsRecord>(
      SYNC_ROLLBACK_SNAPSHOTS_SETTING_ID,
      { entries: nextEntries }
    );
  }

  async listRollbackSnapshots(): Promise<SyncRollbackSnapshotSummary[]> {
    await this.ensureReady();
    const entries = await this.getRollbackSnapshotEntries();
    return entries.map(({ id, createdAt, transactionCount, accountCount }) => ({
      id,
      createdAt,
      transactionCount,
      accountCount,
    }));
  }

  async restoreRollbackSnapshot(
    snapshotId: string
  ): Promise<{ restoredAt: string; transactionCount: number }> {
    return this.runWithSyncLock(async () => {
      await this.ensureReady();
      const entries = await this.getRollbackSnapshotEntries();
      const target = entries.find((entry) => entry.id === snapshotId);
      if (!target) {
        throw new Error('未找到对应的同步前快照');
      }

      const { data: normalizedSnapshot } = normalizeDataIds(sanitizeSyncPayload(target.snapshot));
      await this.dataLifecycleService.applySyncChanges(normalizedSnapshot, {
        preserveSettingKeys: LOCAL_ONLY_SETTING_KEYS,
      });
      this.setPendingReviewPlan(null);
      this.deps.onDataImported?.();

      return {
        restoredAt: target.createdAt,
        transactionCount: target.transactionCount,
      };
    });
  }

  private async getBaseRecord(): Promise<SyncBaseRecord | null> {
    try {
      const record = await this.settingsService.getSetting<SyncBaseRecord>(SYNC_BASE_SETTING_ID);
      if (record?.version === SYNC_MANIFEST_VERSION && record.snapshot && record.shardHashes) {
        return { ...record, snapshot: sanitizeSyncPayload(record.snapshot) };
      }
    } catch {
      void 0;
    }
    return null;
  }

  private async uploadChangedShards(
    config: WebDavConfig,
    serialized: SerializedSyncShards,
    nowIso: string,
    remoteShardHashes?: Record<string, string>,
    encryption?: { key: CryptoKey; meta: SyncEncryptionMeta; forceAll?: boolean }
  ): Promise<void> {
    for (const [path, content] of serialized.shards.entries()) {
      if (!encryption?.forceAll && remoteShardHashes?.[path] === serialized.hashes[path]) continue;
      const payload = encryption
        ? JSON.stringify(await encryptTextWithKey(content, encryption.key))
        : content;
      await webdavClient.putFile(config, path, payload);
    }
    const manifest: SyncManifest = {
      version: SYNC_MANIFEST_VERSION,
      updatedAt: nowIso,
      files: serialized.hashes,
      ...(encryption ? { encryption: encryption.meta } : {}),
    };
    await webdavClient.putFile(config, SYNC_MANIFEST_FILE, JSON.stringify(manifest));
  }

  private async fetchRemoteExportData(
    config: WebDavConfig,
    remoteManifest: SyncManifest,
    baseRecord: SyncBaseRecord | null,
    decryptKey: CryptoKey | null
  ): Promise<ExportData> {
    const cachedShards = baseRecord
      ? extractCachedShardsFromExport(baseRecord.snapshot)
      : new Map<string, unknown>();

    let settingsShard: Partial<SettingsShard> | undefined;
    let metaShard: Partial<MetaShard> | undefined;
    const txShards: Transaction[][] = [];

    for (const [path, remoteHash] of Object.entries(remoteManifest.files)) {
      let parsed: unknown;
      if (baseRecord?.shardHashes[path] === remoteHash && cachedShards.has(path)) {
        parsed = cachedShards.get(path);
      } else {
        const raw = await webdavClient.fetchFile(config, path);
        if (!raw) throw new Error('云端分片文件缺失，请检查云端目录完整性');
        let parsedRaw: unknown;
        try {
          parsedRaw = JSON.parse(raw);
        } catch {
          throw new Error('解析云端分片数据失败，请确认远端文件完整性');
        }
        if (decryptKey) {
          if (!isEncryptedEnvelope(parsedRaw)) {
            throw new Error('云端分片加密格式异常，请确认远端文件完整性');
          }
          const plaintext = await decryptEnvelopeWithKey(parsedRaw, decryptKey);
          parsed = JSON.parse(plaintext);
        } else {
          if (isEncryptedEnvelope(parsedRaw)) {
            throw new Error('云端备份已加密，请先开启端到端加密并输入同步口令');
          }
          parsed = parsedRaw;
        }
      }

      if (path === SYNC_SETTINGS_FILE) {
        settingsShard = parsed as Partial<SettingsShard>;
      } else if (path === SYNC_META_FILE) {
        metaShard = parsed as Partial<MetaShard>;
      } else if (path.startsWith('transactions/')) {
        if (!Array.isArray(parsed)) throw new Error('解析云端账单分片格式无效');
        txShards.push(parsed as Transaction[]);
      }
    }

    return sanitizeSyncPayload(assembleExportDataFromShards(settingsShard, metaShard, txShards));
  }

  private async backupMissingAttachments(
    config: WebDavConfig,
    transactions: Transaction[],
    alreadyUploaded: string[],
    encryptKey: CryptoKey | null,
    forceReupload: boolean = false
  ): Promise<{ uploadedCount: number; nextUploadedIds: string[] }> {
    const uploadedSet = new Set(alreadyUploaded);
    const store = this.deps.attachmentStore;
    if (!store) return { uploadedCount: 0, nextUploadedIds: Array.from(uploadedSet) };

    const referencedIds = new Set<string>();
    for (const tx of transactions) {
      if (tx.voucher?.attachmentId && !(tx as StoredEntity).deletedAt) {
        referencedIds.add(tx.voucher.attachmentId);
      }
    }

    let uploadedCount = 0;
    for (const attId of referencedIds) {
      if (!forceReupload && uploadedSet.has(attId)) continue;
      const local = await store.getAttachment(attId);
      if (!local?.dataUrl) continue;
      const remotePath = `attachments/${attId}.json`;
      if (forceReupload || !(await webdavClient.fileExists(config, remotePath))) {
        const rawJson = JSON.stringify({
          id: local.id,
          name: local.name,
          mimeType: local.mimeType,
          size: local.size,
          dataUrl: local.dataUrl,
        });
        const payload = encryptKey
          ? JSON.stringify(await encryptTextWithKey(rawJson, encryptKey))
          : rawJson;
        await webdavClient.putFile(config, remotePath, payload);
        uploadedCount++;
      }
      uploadedSet.add(attId);
    }

    return { uploadedCount, nextUploadedIds: Array.from(uploadedSet) };
  }

  private async finalizeSyncState(params: {
    config: WebDavConfig;
    transactions: Transaction[];
    shouldBackupAttachments: boolean;
    uploadedAttachmentIds: string[];
    nowIso: string;
    encryptKey: CryptoKey | null;
    forceReuploadAttachments?: boolean;
    uploadedDecryptHtml?: boolean;
    baseSnapshot?: { data: ExportData; shardHashes: Record<string, string> };
  }): Promise<number> {
    let uploadedCount = 0;
    let nextUploadedIds = params.uploadedAttachmentIds;
    if (params.shouldBackupAttachments) {
      const res = await this.backupMissingAttachments(
        params.config,
        params.transactions,
        params.uploadedAttachmentIds,
        params.encryptKey,
        Boolean(params.forceReuploadAttachments)
      );
      uploadedCount = res.uploadedCount;
      nextUploadedIds = res.nextUploadedIds;
    }
    let nextUploadedDecryptHtml = params.uploadedDecryptHtml;
    if (params.encryptKey && !params.uploadedDecryptHtml) {
      nextUploadedDecryptHtml = await this.ensureDecryptHtmlUploaded(
        params.config,
        Boolean(params.uploadedDecryptHtml)
      );
    }
    if (params.baseSnapshot) {
      await this.settingsService.saveSetting<SyncBaseRecord>(SYNC_BASE_SETTING_ID, {
        version: SYNC_MANIFEST_VERSION,
        shardHashes: params.baseSnapshot.shardHashes,
        snapshot: sanitizeSyncPayload(params.baseSnapshot.data),
      });
    }
    await this.recordSyncMetadata({
      lastSyncAt: params.nowIso,
      uploadedAttachmentIds: nextUploadedIds,
      ...(nextUploadedDecryptHtml !== undefined
        ? { uploadedDecryptHtml: nextUploadedDecryptHtml }
        : {}),
    });
    this.setPendingReviewPlan(null);
    this.autoSyncReviewSuppressedForSession = false;
    return uploadedCount;
  }

  async fetchAttachmentFromWebDav(attachmentId: string): Promise<string | null> {
    const { config, encryptionEnabled, encryptionPassphrase } = await this.getWebDavConfig();
    const store = this.deps.attachmentStore;
    if (!config?.url || !config.username || !config.password || !store) return null;

    try {
      const content = await webdavClient.fetchFile(config, `attachments/${attachmentId}.json`);
      if (!content) return null;
      let parsedUnknown: unknown = JSON.parse(content);
      if (isEncryptedEnvelope(parsedUnknown)) {
        if (!encryptionEnabled || !encryptionPassphrase) return null;
        const manifestRaw = await webdavClient.fetchFile(config, SYNC_MANIFEST_FILE);
        if (!manifestRaw) return null;
        const manifest: unknown = JSON.parse(manifestRaw);
        if (!isValidSyncManifest(manifest) || !manifest.encryption) return null;
        const key = await verifyAndDeriveSyncKey(encryptionPassphrase, manifest.encryption);
        const plaintext = await decryptEnvelopeWithKey(parsedUnknown, key);
        parsedUnknown = JSON.parse(plaintext);
      }
      const parsed = parsedUnknown as Partial<AttachmentRecord>;
      if (!parsed.dataUrl) return null;
      await store.saveAttachment({
        id: attachmentId,
        name: parsed.name || attachmentId,
        mimeType: parsed.mimeType || 'image/jpeg',
        size: parsed.size || '',
        dataUrl: parsed.dataUrl,
      });
      return parsed.dataUrl;
    } catch {
      return null;
    }
  }

  private resolveValidatedConfig(customConfig?: WebDavConfig): WebDavConfig {
    if (!customConfig) throw new Error('未配置 WebDAV 服务器信息，请先设置');
    if (!customConfig.url || !customConfig.username || !customConfig.password) {
      throw new Error('WebDAV 服务器地址、账号或密码不能为空');
    }
    return customConfig;
  }

  private async resolveEncryptionContext(
    encryptionEnabled: boolean,
    encryptionPassphrase: string,
    remoteEncryptionMeta?: SyncEncryptionMeta
  ): Promise<{
    encryptKey: CryptoKey | null;
    decryptKey: CryptoKey | null;
    meta?: SyncEncryptionMeta;
    modeChanged: boolean;
  }> {
    if (remoteEncryptionMeta) {
      if (!encryptionEnabled || !encryptionPassphrase) {
        throw new Error('云端备份已加密，请先开启端到端加密并填写同步口令');
      }
      const key = await verifyAndDeriveSyncKey(encryptionPassphrase, remoteEncryptionMeta);
      return { encryptKey: key, decryptKey: key, meta: remoteEncryptionMeta, modeChanged: false };
    }

    if (encryptionEnabled) {
      const { encryption, key } = await createSyncEncryptionMeta(encryptionPassphrase);
      return { encryptKey: key, decryptKey: null, meta: encryption, modeChanged: true };
    }

    return { encryptKey: null, decryptKey: null, modeChanged: false };
  }

  async prepareWebDavSync(
    customConfig?: WebDavConfig,
    options?: {
      syncAttachments?: boolean;
      encryptionEnabled?: boolean;
      encryptionPassphrase?: string;
    }
  ): Promise<WebDavSyncPrepareResult> {
    return this.runWithSyncLock(async () => {
      await this.ensureReady();
      const stored = await this.getWebDavConfig();
      const config = this.resolveValidatedConfig(customConfig || stored.config || undefined);
      const shouldBackupAttachments = options?.syncAttachments ?? stored.syncAttachments;
      const encryptionEnabled = options?.encryptionEnabled ?? stored.encryptionEnabled;
      const encryptionPassphrase = options?.encryptionPassphrase ?? stored.encryptionPassphrase;

      const rawLocalData = await this.dataLifecycleService.exportData({ includeTombstones: true });
      const localData = sanitizeSyncPayload(rawLocalData);
      const localSerialized = serializeExportDataToShards(localData);
      const remoteManifestContent = await webdavClient.fetchFile(config, SYNC_MANIFEST_FILE);
      const now = new Date().toISOString();

      if (!remoteManifestContent) {
        const encCtx = await this.resolveEncryptionContext(encryptionEnabled, encryptionPassphrase);
        await this.uploadChangedShards(
          config,
          localSerialized,
          now,
          undefined,
          encCtx.encryptKey && encCtx.meta
            ? { key: encCtx.encryptKey, meta: encCtx.meta, forceAll: true }
            : undefined
        );
        const uploadedAttachments = await this.finalizeSyncState({
          config,
          transactions: localData.transactions,
          shouldBackupAttachments,
          uploadedAttachmentIds: stored.uploadedAttachmentIds,
          nowIso: now,
          encryptKey: encCtx.encryptKey,
          forceReuploadAttachments: encCtx.modeChanged && Boolean(encCtx.encryptKey),
          uploadedDecryptHtml: stored.uploadedDecryptHtml,
          baseSnapshot: { data: localData, shardHashes: localSerialized.hashes },
        });
        return {
          status: 'first_backup',
          uploadedAttachments,
          message:
            uploadedAttachments > 0
              ? `首次备份成功，已上传账本及 ${uploadedAttachments} 个凭证附件`
              : '首次备份成功，已上传账本数据到云端',
        };
      }

      let parsedManifest: unknown;
      try {
        parsedManifest = JSON.parse(remoteManifestContent);
      } catch {
        throw new Error('云端同步索引文件损坏，请清空云端旧文件后重新同步');
      }
      if (!isValidSyncManifest(parsedManifest)) {
        throw new Error('云端同步数据格式不兼容或已损坏，请清空云端旧文件后重新同步');
      }

      const encCtx = await this.resolveEncryptionContext(
        encryptionEnabled,
        encryptionPassphrase,
        parsedManifest.encryption
      );

      const baseRecord = await this.getBaseRecord();
      const hashesUnchanged =
        !encCtx.modeChanged &&
        baseRecord &&
        areValuesCanonicallyEqual(parsedManifest.files, baseRecord.shardHashes) &&
        areValuesCanonicallyEqual(localSerialized.hashes, baseRecord.shardHashes);

      if (hashesUnchanged) {
        const uploadedAttachments = await this.finalizeSyncState({
          config,
          transactions: localData.transactions,
          shouldBackupAttachments,
          uploadedAttachmentIds: stored.uploadedAttachmentIds,
          nowIso: now,
          encryptKey: encCtx.encryptKey,
          uploadedDecryptHtml: stored.uploadedDecryptHtml,
        });
        const attSuffix = uploadedAttachments > 0 ? `，另备份 ${uploadedAttachments} 个凭证附件` : '';
        return { status: 'up_to_date', uploadedAttachments, message: `同步完成：数据已是最新${attSuffix}` };
      }

      const rawRemoteData = await this.fetchRemoteExportData(
        config,
        parsedManifest,
        baseRecord,
        encCtx.decryptKey
      );
      const normalizedRemoteRes = normalizeDataIds(rawRemoteData);
      const remoteData = normalizedRemoteRes.data;
      const remoteNeedsNormalization = normalizedRemoteRes.changed;
      const baseSnapshot = baseRecord?.snapshot
        ? normalizeDataIds(sanitizeSyncPayload(baseRecord.snapshot)).data
        : null;
      const plan = buildThreeWaySyncPlan(localData, remoteData, baseSnapshot);

      if (plan.isStrictlyEqual && !encCtx.modeChanged && !remoteNeedsNormalization) {
        const uploadedAttachments = await this.finalizeSyncState({
          config,
          transactions: localData.transactions,
          shouldBackupAttachments,
          uploadedAttachmentIds: stored.uploadedAttachmentIds,
          nowIso: now,
          encryptKey: encCtx.encryptKey,
          uploadedDecryptHtml: stored.uploadedDecryptHtml,
          baseSnapshot: { data: localData, shardHashes: localSerialized.hashes },
        });
        const attSuffix = uploadedAttachments > 0 ? `，另备份 ${uploadedAttachments} 个凭证附件` : '';
        return { status: 'up_to_date', uploadedAttachments, message: `同步完成：数据已是最新${attSuffix}` };
      }

      if (!plan.requiresReview) {
        const committed = await this.commitWebDavSyncUnlocked(plan, {}, config, {
          syncAttachments: shouldBackupAttachments,
          preparedLocalHashes: localSerialized.hashes,
          remoteShardHashes: parsedManifest.files,
          forceUploadRemote: remoteNeedsNormalization,
          encryptionEnabled,
          encryptionPassphrase,
          remoteEncryptionMeta: parsedManifest.encryption,
        });
        return {
          status: 'synced',
          message: committed.message,
          stats: committed.stats,
          uploadedAttachments: committed.uploadedAttachments,
        };
      }

      const totalNeedConfirm = plan.incomingItems.length + plan.conflictItems.length;
      this.setPendingReviewPlan({
        plan,
        config,
        syncAttachments: shouldBackupAttachments,
        preparedLocalHashes: localSerialized.hashes,
        remoteShardHashes: parsedManifest.files,
        forceUploadRemote: remoteNeedsNormalization,
        encryptionEnabled,
        encryptionPassphrase,
        remoteEncryptionMeta: parsedManifest.encryption,
      });

      return {
        status: 'needs_review',
        plan,
        config,
        syncAttachments: shouldBackupAttachments,
        message: `检测到 ${totalNeedConfirm} 项云端下发或差异变更，请确认合并方式`,
      };
    });
  }

  async commitWebDavSync(
    plan: SyncDiffPlan,
    resolutions: Record<string, SyncResolutionChoice> = {},
    customConfig?: WebDavConfig,
    options?: {
      syncAttachments?: boolean;
      preparedLocalHashes?: Record<string, string>;
      remoteShardHashes?: Record<string, string>;
      forceUploadRemote?: boolean;
      encryptionEnabled?: boolean;
      encryptionPassphrase?: string;
      remoteEncryptionMeta?: SyncEncryptionMeta;
    }
  ): Promise<WebDavSyncCommitResult> {
    return this.runWithSyncLock(() =>
      this.commitWebDavSyncUnlocked(plan, resolutions, customConfig, options)
    );
  }

  private async commitWebDavSyncUnlocked(
    plan: SyncDiffPlan,
    resolutions: Record<string, SyncResolutionChoice> = {},
    customConfig?: WebDavConfig,
    options?: {
      syncAttachments?: boolean;
      preparedLocalHashes?: Record<string, string>;
      remoteShardHashes?: Record<string, string>;
      forceUploadRemote?: boolean;
      encryptionEnabled?: boolean;
      encryptionPassphrase?: string;
      remoteEncryptionMeta?: SyncEncryptionMeta;
    }
  ): Promise<WebDavSyncCommitResult> {
    await this.ensureReady();
    const stored = await this.getWebDavConfig();
    const config = this.resolveValidatedConfig(customConfig || stored.config || undefined);
    const shouldBackupAttachments = options?.syncAttachments ?? stored.syncAttachments;
    const encryptionEnabled =
      options?.encryptionEnabled ??
      this.pendingReviewPlan?.encryptionEnabled ??
      stored.encryptionEnabled;
    const encryptionPassphrase =
      options?.encryptionPassphrase ??
      this.pendingReviewPlan?.encryptionPassphrase ??
      stored.encryptionPassphrase;
    const remoteEncryptionMeta =
      options?.remoteEncryptionMeta ?? this.pendingReviewPlan?.remoteEncryptionMeta;
    const effectiveRemoteShardHashes =
      options?.remoteShardHashes ?? this.pendingReviewPlan?.remoteShardHashes;
    const expectedLocalHashes =
      options?.preparedLocalHashes ?? this.pendingReviewPlan?.preparedLocalHashes;
    const forceUploadRemote =
      options?.forceUploadRemote ?? this.pendingReviewPlan?.forceUploadRemote ?? false;

    if (expectedLocalHashes) {
      const currentRawLocal = await this.dataLifecycleService.exportData({
        includeTombstones: true,
      });
      const currentLocalHashes = serializeExportDataToShards(
        sanitizeSyncPayload(currentRawLocal)
      ).hashes;
      if (!areValuesCanonicallyEqual(currentLocalHashes, expectedLocalHashes)) {
        this.setPendingReviewPlan(null);
        throw new Error('本地数据在审核期间已变更，请重新同步确认');
      }
    }

    const now = new Date().toISOString();

    const encCtx = await this.resolveEncryptionContext(
      encryptionEnabled,
      encryptionPassphrase,
      remoteEncryptionMeta
    );

    const mergeResult = resolveSyncPlan(plan, resolutions, { retainTombstones: true, nowIso: now });
    const normalizedMerged = normalizeDataIds(sanitizeSyncPayload(mergeResult.merged));
    const cleanMerged = normalizedMerged.data;
    const mergedSerialized = serializeExportDataToShards(cleanMerged);
    const effectiveChangedLocal = mergeResult.changedLocal || normalizedMerged.changed;
    const effectiveChangedRemote =
      mergeResult.changedRemote || normalizedMerged.changed || forceUploadRemote;

    if (effectiveChangedRemote || encCtx.modeChanged) {
      await this.uploadChangedShards(
        config,
        mergedSerialized,
        now,
        effectiveRemoteShardHashes,
        encCtx.encryptKey && encCtx.meta
          ? { key: encCtx.encryptKey, meta: encCtx.meta, forceAll: encCtx.modeChanged }
          : undefined
      );
    }

    if (effectiveChangedLocal) {
      await this.savePreSyncRollbackSnapshot(plan.localSnapshot, now);
      await this.dataLifecycleService.applySyncChanges(cleanMerged, {
        preserveSettingKeys: LOCAL_ONLY_SETTING_KEYS,
      });
      this.deps.onDataImported?.();
    }

    const uploadedAttachments = await this.finalizeSyncState({
      config,
      transactions: cleanMerged.transactions,
      shouldBackupAttachments,
      uploadedAttachmentIds: stored.uploadedAttachmentIds,
      nowIso: now,
      encryptKey: encCtx.encryptKey,
      forceReuploadAttachments: encCtx.modeChanged && Boolean(encCtx.encryptKey),
      uploadedDecryptHtml: stored.uploadedDecryptHtml,
      baseSnapshot: { data: cleanMerged, shardHashes: mergedSerialized.hashes },
    });

    const localChanges =
      mergeResult.stats.addedLocal + mergeResult.stats.updatedLocal + mergeResult.stats.deletedLocal;
    const remoteChanges =
      mergeResult.stats.addedRemote + mergeResult.stats.updatedRemote + mergeResult.stats.deletedRemote;
    const attachmentSuffix =
      uploadedAttachments > 0 ? `，另备份 ${uploadedAttachments} 个凭证附件` : '';

    const message =
      localChanges > 0 || remoteChanges > 0
        ? `同步完成：本地合并 ${localChanges} 项，云端更新 ${remoteChanges} 项${attachmentSuffix}`
        : `同步完成：数据已是最新${attachmentSuffix}`;

    return {
      success: true,
      changedLocal: effectiveChangedLocal,
      changedRemote: effectiveChangedRemote,
      message,
      stats: mergeResult.stats,
      uploadedAttachments,
    };
  }

  async syncWithWebDav(
    customConfig?: WebDavConfig,
    options?: { syncAttachments?: boolean }
  ): Promise<{
    success: boolean;
    message: string;
    stats?: DiffStats;
    uploadedAttachments?: number;
  }> {
    const prep = await this.prepareWebDavSync(customConfig, options);
    if (prep.status === 'needs_review' && prep.plan) {
      const committed = await this.commitWebDavSync(prep.plan, {}, prep.config, options);
      return {
        success: true,
        message: committed.message,
        stats: committed.stats,
        uploadedAttachments: committed.uploadedAttachments,
      };
    }
    return {
      success: true,
      message: prep.message,
      stats: prep.stats,
      uploadedAttachments: prep.uploadedAttachments,
    };
  }
}

export const syncService = new SyncService();
