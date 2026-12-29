import { create } from 'zustand';
import { core } from '../core';
import type { ExportData, ExportOptions } from '../types/adapter';
import type { SyncService } from '../domain/sync/syncService';
import type { WebDavConfig } from '../domain/sync/webdavClient';
import type { AttachmentRecord } from '../core/attachments/attachmentStore';

interface SyncStoreState {
  pendingReviewCount: number;
  refreshPendingReviewCount: () => void;
  getPendingReview: SyncService['getPendingReview'];
  clearPendingReview: SyncService['clearPendingReview'];
  getWebDavConfig: SyncService['getWebDavConfig'];
  saveWebDavConfig: SyncService['saveWebDavConfig'];
  setEncryptionConfig: SyncService['setEncryptionConfig'];
  clearStoredSecrets: SyncService['clearStoredSecrets'];
  setAutoSyncDaily: SyncService['setAutoSyncDaily'];
  setSyncAttachments: SyncService['setSyncAttachments'];
  runAutoSyncIfNeeded: SyncService['runAutoSyncIfNeeded'];
  listRollbackSnapshots: SyncService['listRollbackSnapshots'];
  restoreRollbackSnapshot: SyncService['restoreRollbackSnapshot'];
  prepareWebDavSync: SyncService['prepareWebDavSync'];
  commitWebDavSync: SyncService['commitWebDavSync'];
  testWebDavConnection: (config: WebDavConfig) => Promise<boolean>;
  exportData: (options?: ExportOptions) => Promise<ExportData>;
  restoreBackup: (data: ExportData) => Promise<void>;
  exportCsvRange: (options: {
    start: string | null;
    end: string | null;
  }) => Promise<{ csvContent: string; exportedCount: number }>;
  clearAllData: () => Promise<void>;
  saveVoucherAttachment: (input: {
    id?: string;
    name: string;
    mimeType: string;
    size: string;
    dataUrl: string;
  }) => Promise<AttachmentRecord>;
  resolveVoucherDataUrl: (
    attachmentId: string,
    onFetchRemote?: (attachmentId: string) => Promise<string | null>
  ) => Promise<string | null>;
}

const getInitialPendingCount = (): number => core.syncService.getPendingReviewCount?.() ?? 0;

export const useSyncStore = create<SyncStoreState>((set) => {
  const syncPendingCount = () => {
    set({ pendingReviewCount: core.syncService.getPendingReviewCount?.() ?? 0 });
  };

  core.syncService.subscribePendingReview?.(syncPendingCount);

  return {
    pendingReviewCount: getInitialPendingCount(),

    refreshPendingReviewCount: syncPendingCount,

    getPendingReview: () => core.syncService.getPendingReview?.() ?? null,

    clearPendingReview: () => {
      core.syncService.clearPendingReview?.();
      syncPendingCount();
    },

    getWebDavConfig: () => core.syncService.getWebDavConfig(),

    saveWebDavConfig: (config, options) => core.syncService.saveWebDavConfig(config, options),

    setEncryptionConfig: (enabled, passphrase) =>
      core.syncService.setEncryptionConfig(enabled, passphrase),

    clearStoredSecrets: () => core.syncService.clearStoredSecrets(),

    setAutoSyncDaily: (enabled) => core.syncService.setAutoSyncDaily(enabled),

    setSyncAttachments: (enabled) => core.syncService.setSyncAttachments(enabled),

    runAutoSyncIfNeeded: (callbacks) => core.syncService.runAutoSyncIfNeeded(callbacks),

    listRollbackSnapshots: () => core.syncService.listRollbackSnapshots?.() ?? Promise.resolve([]),

    restoreRollbackSnapshot: (snapshotId) => core.syncService.restoreRollbackSnapshot(snapshotId),

    prepareWebDavSync: (customConfig, options) =>
      core.syncService.prepareWebDavSync(customConfig, options),

    commitWebDavSync: (plan, resolutions, customConfig, options) =>
      core.syncService.commitWebDavSync(plan, resolutions, customConfig, options),

    testWebDavConnection: (config) => core.syncService.testWebDavConnection(config),

    exportData: (options) => core.dataLifecycleService.exportData(options),

    restoreBackup: (data) => core.dataLifecycleService.restoreBackup(data),

    exportCsvRange: (options) => core.dataLifecycleService.exportCsvRange(options),

    clearAllData: () => core.dataLifecycleService.clearAllData(),

    saveVoucherAttachment: (input) => core.attachmentStore.saveAttachment(input),

    resolveVoucherDataUrl: async (attachmentId, onFetchRemote) => {
      const local = await core.attachmentStore.getAttachment(attachmentId);
      if (local?.dataUrl) {
        return local.dataUrl;
      }
      const remoteFetcher =
        onFetchRemote || ((id: string) => core.syncService.fetchAttachmentFromWebDav(id));
      return remoteFetcher(attachmentId);
    },
  };
});
