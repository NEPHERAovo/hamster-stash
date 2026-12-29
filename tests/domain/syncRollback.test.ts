import { describe, it, expect, vi, afterEach } from 'vitest';
import { STORES } from '../../src/core/db/schema';
import { MemoryAdapter } from '../../src/core/adapters/MemoryAdapter';
import { SettingsRepository } from '../../src/core/repositories/SettingsRepository';
import { RollbackSnapshotRepository } from '../../src/core/repositories/RollbackSnapshotRepository';
import { TransactionRepository } from '../../src/core/repositories/TransactionRepository';
import { DataLifecycleService } from '../../src/domain/data/dataLifecycleService';
import { SettingsService } from '../../src/domain/settings/settingsService';
import {
  MAX_ROLLBACK_SNAPSHOTS,
  SYNC_ROLLBACK_SNAPSHOTS_SETTING_ID,
  SyncService,
} from '../../src/domain/sync/syncService';
import { serializeExportDataToShards, SYNC_MANIFEST_FILE, SYNC_MANIFEST_VERSION } from '../../src/domain/sync/syncShards';
import { webdavClient, type WebDavConfig } from '../../src/domain/sync/webdavClient';
import type { ExportData } from '../../src/types/adapter';
import type { Transaction } from '../../src/types/transaction';

const CONFIG: WebDavConfig = {
  url: 'https://dav.example.com/dav/',
  username: 'alice',
  password: 'secret',
  syncPath: 'hamsterstash',
  proxyMode: 'direct',
};

function makeTx(id: string, amount: number, note: string): Transaction {
  return {
    id,
    type: 'expense',
    amount,
    categoryId: 'cat_food',
    accountId: 'acct_1',
    date: '2026-11-20',
    note,
    createdAt: '2026-11-20T08:00:00.000Z',
    updatedAt: '2026-11-20T08:00:00.000Z',
  };
}

function makeSnapshot(txs: Transaction[]): ExportData {
  return {
    version: '4.0.0',
    exportedAt: '2026-11-20T08:00:00.000Z',
    transactions: txs,
    accounts: [
      {
        id: 'acct_1',
        name: '现金',
        type: 'savings',
        balance: 100000,
        currency: 'CNY',
        icon: 'wallet',
        sortOrder: 1,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-11-20T08:00:00.000Z',
      },
    ],
    categories: [
      {
        id: 'cat_food',
        name: '餐饮',
        type: 'expense',
        icon: 'utensils',
        color: 'var(--cat-food)',
        sortOrder: 1,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ],
    settings: {},
    plugins: { data: [], settings: {} },
  };
}

describe('SyncService pre-sync rollback snapshots', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('captures pre-sync snapshot before mutating local data, excludes it from remote shards, and restores cleanly', async () => {
    const adapter = new MemoryAdapter();
    await adapter.initialize();
    const settingsService = new SettingsService(new SettingsRepository(adapter));
    const rollbackSnapshotRepo = new RollbackSnapshotRepository(adapter);
    const lifecycle = new DataLifecycleService(adapter);
    const onDataImported = vi.fn();
    const service = new SyncService({
      settingsService,
      dataLifecycleService: lifecycle,
      rollbackSnapshotRepo,
      onDataImported,
    });

    await lifecycle.restoreBackup(makeSnapshot([makeTx('tx_local', 1500, '本地原账单')]));
    await service.saveWebDavConfig(CONFIG);

    const remoteData = makeSnapshot([makeTx('tx_remote', 8800, '云端账单')]);
    const remoteSerialized = serializeExportDataToShards(remoteData);
    const remoteFiles: Record<string, string> = {
      [SYNC_MANIFEST_FILE]: JSON.stringify({
        version: SYNC_MANIFEST_VERSION,
        updatedAt: '2026-11-21T08:00:00.000Z',
        files: remoteSerialized.hashes,
      }),
    };
    for (const [path, content] of remoteSerialized.shards.entries()) {
      remoteFiles[path] = content;
    }

    const uploadedFiles: Record<string, string> = {};
    vi.spyOn(webdavClient, 'fetchFile').mockImplementation(async (_cfg, path) => remoteFiles[path] ?? null);
    vi.spyOn(webdavClient, 'fileExists').mockResolvedValue(true);
    vi.spyOn(webdavClient, 'putFile').mockImplementation(async (_cfg, path, content) => {
      uploadedFiles[path] = content;
    });

    const prep = await service.prepareWebDavSync(CONFIG);
    expect(prep.status).toBe('needs_review');

    const resolutions: Record<string, 'remote'> = {};
    for (const item of [...prep.plan!.conflictItems, ...prep.plan!.incomingItems]) {
      resolutions[item.key] = 'remote';
    }
    const committed = await service.commitWebDavSync(prep.plan!, resolutions, CONFIG);
    expect(committed.changedLocal).toBe(true);

    const afterSync = await lifecycle.exportData();
    expect(afterSync.transactions.map((t) => t.id)).toContain('tx_remote');

    const snapshots = await service.listRollbackSnapshots();
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0].transactionCount).toBe(1);
    expect(snapshots[0].accountCount).toBe(1);
    expect(await adapter.get(STORES.SETTINGS, SYNC_ROLLBACK_SNAPSHOTS_SETTING_ID)).toBeNull();
    expect(await adapter.getAll(STORES.ROLLBACK_SNAPSHOTS)).toHaveLength(1);

    if (uploadedFiles['settings.json']) {
      expect(uploadedFiles['settings.json']).not.toContain(SYNC_ROLLBACK_SNAPSHOTS_SETTING_ID);
    }

    await service.restoreRollbackSnapshot(snapshots[0].id);

    const afterRollback = await lifecycle.exportData();
    expect(afterRollback.transactions.map((t) => t.id)).toEqual(['tx_local']);
    expect(onDataImported).toHaveBeenCalledTimes(2);

    const storedCfg = await service.getWebDavConfig();
    expect(storedCfg.config?.url).toBe(CONFIG.url);
  });

  it('retains at most MAX_ROLLBACK_SNAPSHOTS newest entries', async () => {
    const adapter = new MemoryAdapter();
    await adapter.initialize();
    const settingsService = new SettingsService(new SettingsRepository(adapter));
    const rollbackSnapshotRepo = new RollbackSnapshotRepository(adapter);
    const lifecycle = new DataLifecycleService(adapter);
    const service = new SyncService({
      settingsService,
      dataLifecycleService: lifecycle,
      rollbackSnapshotRepo,
    });

    vi.spyOn(webdavClient, 'fileExists').mockResolvedValue(true);
    vi.spyOn(webdavClient, 'putFile').mockResolvedValue();

    await lifecycle.restoreBackup(makeSnapshot([makeTx('tx_local_0', 1000, 'local-0')]));
    await service.saveWebDavConfig(CONFIG);

    for (let i = 1; i <= MAX_ROLLBACK_SNAPSHOTS + 2; i++) {
      await adapter.put(STORES.TRANSACTIONS, makeTx(`tx_local_${i}`, i * 1000, `local-${i}`));
      const remoteSnap = makeSnapshot([makeTx(`tx_remote_${i}`, i * 2000, `remote-${i}`)]);
      const remoteSer = serializeExportDataToShards(remoteSnap);
      const remoteFiles: Record<string, string> = {
        [SYNC_MANIFEST_FILE]: JSON.stringify({
          version: SYNC_MANIFEST_VERSION,
          updatedAt: `2026-11-2${i}T08:00:00.000Z`,
          files: remoteSer.hashes,
        }),
      };
      for (const [path, content] of remoteSer.shards.entries()) {
        remoteFiles[path] = content;
      }
      vi.spyOn(webdavClient, 'fetchFile').mockImplementation(async (_cfg, path) => remoteFiles[path] ?? null);

      const prep = await service.prepareWebDavSync(CONFIG);
      if (prep.status === 'needs_review' && prep.plan) {
        const resolutions: Record<string, 'remote'> = {};
        for (const item of [...prep.plan.conflictItems, ...prep.plan.incomingItems]) {
          resolutions[item.key] = 'remote';
        }
        await service.commitWebDavSync(prep.plan, resolutions, CONFIG);
      }
    }

    const snapshots = await service.listRollbackSnapshots();
    expect(snapshots).toHaveLength(MAX_ROLLBACK_SNAPSHOTS);
    expect(await adapter.getAll(STORES.ROLLBACK_SNAPSHOTS)).toHaveLength(MAX_ROLLBACK_SNAPSHOTS);
  });

  it('supports indexed TransactionRepository queries across month, account, offset, loan, and voucher', async () => {
    const adapter = new MemoryAdapter();
    await adapter.initialize();
    const txRepo = new TransactionRepository(adapter);

    await txRepo.create({
      id: 'tx_exp',
      type: 'expense',
      amount: 5000,
      accountId: 'a1',
      categoryId: 'cat_food',
      date: '2026-12-01',
      voucher: { attachmentId: 'att_1', fileName: 'r.jpg', fileSize: '1 KB', mimeType: 'image/jpeg' },
    });
    await txRepo.create({
      id: 'tx_off',
      type: 'income',
      amount: 2000,
      accountId: 'a2',
      categoryId: 'cat_other_in',
      date: '2026-12-05',
      offsetTransactionId: 'tx_exp',
    });
    await txRepo.create({
      id: 'tx_xfer',
      type: 'transfer',
      amount: 3000,
      accountId: 'a2',
      toAccountId: 'a1',
      categoryId: 'cat_transfer',
      date: '2026-11-28',
    });
    await txRepo.create({
      id: 'tx_repay',
      type: 'loan',
      amount: 1000,
      accountId: 'a1',
      categoryId: 'cat_loan_repay',
      loanDirection: 'lend',
      loanRole: 'repayment',
      relatedLoanId: 'tx_origin',
      date: '2026-12-10',
    });

    expect((await txRepo.findByMonth('2026-12')).map((t) => t.id)).toEqual(['tx_repay', 'tx_off', 'tx_exp']);
    expect((await txRepo.findByAccount('a1')).map((t) => t.id)).toEqual(['tx_repay', 'tx_exp', 'tx_xfer']);
    expect((await txRepo.findOffsetsByExpenseId('tx_exp')).map((t) => t.id)).toEqual(['tx_off']);
    expect((await txRepo.findRepaymentsByLoanId('tx_origin')).map((t) => t.id)).toEqual(['tx_repay']);
    expect(await txRepo.hasVoucherAttachment('att_1')).toBe(true);
    expect(await txRepo.hasVoucherAttachment('att_missing')).toBe(false);
  });
});
