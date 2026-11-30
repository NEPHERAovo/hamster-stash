import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { MemoryAdapter } from '../../src/core/adapters/MemoryAdapter';
import { SettingsRepository } from '../../src/core/repositories/SettingsRepository';
import { DataLifecycleService } from '../../src/domain/data/dataLifecycleService';
import { SettingsService } from '../../src/domain/settings/settingsService';
import { computeMonthSummary } from '../../src/domain/finance/balanceCalculator';
import {
  assembleExportDataFromShards,
  isValidSyncManifest,
  serializeExportDataToShards,
  SYNC_MANIFEST_FILE,
  SYNC_META_FILE,
  SYNC_SETTINGS_FILE,
  type MetaShard,
  type SettingsShard,
  type SyncManifest,
} from '../../src/domain/sync/syncShards';
import {
  decryptEnvelopeWithKey,
  isEncryptedEnvelope,
  verifyAndDeriveSyncKey,
} from '../../src/domain/sync/syncCrypto';
import { SyncService } from '../../src/domain/sync/syncService';
import { webdavClient, type WebDavConfig } from '../../src/domain/sync/webdavClient';
import type { ExportData } from '../../src/types/adapter';
import type { Transaction } from '../../src/types/transaction';

const FIXTURES_DIR = join(process.cwd(), 'tests', 'fixtures');
const E2EE_PASSPHRASE = 'fixture-passphrase-2026';

function readFixtureText(...segments: string[]): string {
  return readFileSync(join(FIXTURES_DIR, ...segments), 'utf8');
}

function readFixtureJson<T>(...segments: string[]): T {
  return JSON.parse(readFixtureText(...segments)) as T;
}

const TEST_WEBDAV_CONFIG: WebDavConfig = {
  url: 'https://dav.example.com/dav/',
  username: 'alice',
  password: 'app-password',
  syncPath: 'hamsterstash',
  proxyMode: 'direct',
};

describe('Schema & Sync Format Forward Compatibility', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('restores frozen ExportData v4.0.0 baseline losslessly across all stores and financial invariants', async () => {
    const baseline = readFixtureJson<ExportData>('export-v4-baseline.json');
    const adapter = new MemoryAdapter();
    await adapter.initialize();
    const lifecycle = new DataLifecycleService(adapter);

    await lifecycle.restoreBackup(baseline);
    const exported = await lifecycle.exportData({ includeTombstones: true });

    expect(exported.version).toBe('4.0.0');
    expect(exported.accounts).toHaveLength(2);
    expect(exported.categories).toHaveLength(3);
    expect(exported.transactions).toHaveLength(8);
    expect(exported.plugins.data).toHaveLength(1);
    expect(exported.plugins.settings['owned-items:sortOption']).toBeDefined();

    const creditAccount = exported.accounts.find((a) => a.id === 'acct_cmb_credit');
    expect(creditAccount?.type).toBe('credit');
    expect(creditAccount?.creditLimit).toBe(3000000);
    expect(creditAccount?.repaymentDay).toBe(25);

    const novTxs = exported.transactions.filter((t) => t.date.startsWith('2026-11'));
    const summaryNoAmort = computeMonthSummary(novTxs, exported.transactions, {
      currentMonth: '2026-11',
      isAmortizationEnabled: false,
    });
    expect(summaryNoAmort.totalIncome).toBe(0);
    expect(summaryNoAmort.totalExpense).toBe(615000);

    const summaryWithAmort = computeMonthSummary(novTxs, exported.transactions, {
      currentMonth: '2026-11',
      isAmortizationEnabled: true,
    });
    expect(summaryWithAmort.totalExpense).toBe(65000);
  });

  it('keeps frozen manifest v2 plaintext shard hashes and assembly strictly compatible', () => {
    const baseline = readFixtureJson<ExportData>('export-v4-baseline.json');
    const manifest = readFixtureJson<SyncManifest>('sync-v2-plain', SYNC_MANIFEST_FILE);

    expect(isValidSyncManifest(manifest)).toBe(true);

    const serialized = serializeExportDataToShards(baseline);
    expect(serialized.hashes).toEqual(manifest.files);

    const settingsShard = readFixtureJson<SettingsShard>('sync-v2-plain', SYNC_SETTINGS_FILE);
    const metaShard = readFixtureJson<MetaShard>('sync-v2-plain', SYNC_META_FILE);
    const tx2025 = readFixtureJson<Transaction[]>('sync-v2-plain', 'transactions', '2025.json');
    const tx2026 = readFixtureJson<Transaction[]>('sync-v2-plain', 'transactions', '2026.json');

    const assembled = assembleExportDataFromShards(settingsShard, metaShard, [tx2025, tx2026]);
    expect(assembled.transactions).toHaveLength(baseline.transactions.length);
    expect(assembled.accounts).toHaveLength(baseline.accounts.length);
    expect(assembled.categories).toHaveLength(baseline.categories.length);
    expect(assembled.plugins.data).toHaveLength(baseline.plugins.data.length);
  });

  it('decrypts frozen manifest v2 E2EE shards with AES-256-GCM and syncs into a clean local store', async () => {
    const baseline = readFixtureJson<ExportData>('export-v4-baseline.json');
    const manifest = readFixtureJson<SyncManifest>('sync-v2-e2ee', SYNC_MANIFEST_FILE);

    expect(isValidSyncManifest(manifest)).toBe(true);
    expect(manifest.encryption).toBeDefined();

    await expect(
      verifyAndDeriveSyncKey('wrong-passphrase', manifest.encryption!)
    ).rejects.toThrow();

    const key = await verifyAndDeriveSyncKey(E2EE_PASSPHRASE, manifest.encryption!);
    const encSettings = readFixtureJson<unknown>('sync-v2-e2ee', SYNC_SETTINGS_FILE);
    expect(isEncryptedEnvelope(encSettings)).toBe(true);
    const plainSettings = JSON.parse(
      await decryptEnvelopeWithKey(encSettings as Parameters<typeof decryptEnvelopeWithKey>[0], key)
    ) as SettingsShard;
    expect(plainSettings.settings.app_preferences).toBeDefined();

    const remoteFiles: Record<string, string> = {
      [SYNC_MANIFEST_FILE]: readFixtureText('sync-v2-e2ee', SYNC_MANIFEST_FILE),
      [SYNC_SETTINGS_FILE]: readFixtureText('sync-v2-e2ee', SYNC_SETTINGS_FILE),
      [SYNC_META_FILE]: readFixtureText('sync-v2-e2ee', SYNC_META_FILE),
      'transactions/2025.json': readFixtureText('sync-v2-e2ee', 'transactions', '2025.json'),
      'transactions/2026.json': readFixtureText('sync-v2-e2ee', 'transactions', '2026.json'),
    };

    vi.spyOn(webdavClient, 'fetchFile').mockImplementation(async (_cfg, path) => {
      return remoteFiles[path] ?? null;
    });
    vi.spyOn(webdavClient, 'fileExists').mockResolvedValue(true);
    vi.spyOn(webdavClient, 'putFile').mockResolvedValue();

    const adapter = new MemoryAdapter();
    await adapter.initialize();
    const settingsService = new SettingsService(new SettingsRepository(adapter));
    const lifecycle = new DataLifecycleService(adapter);
    const syncService = new SyncService({
      settingsService,
      dataLifecycleService: lifecycle,
    });

    const prep = await syncService.prepareWebDavSync(TEST_WEBDAV_CONFIG, {
      encryptionEnabled: true,
      encryptionPassphrase: E2EE_PASSPHRASE,
    });

    expect(prep.status).toBe('needs_review');
    expect(prep.plan).toBeDefined();
    expect(prep.plan!.remoteSnapshot.transactions).toHaveLength(baseline.transactions.length);

    const resolutions: Record<string, 'remote'> = {};
    for (const item of [...prep.plan!.conflictItems, ...prep.plan!.incomingItems]) {
      resolutions[item.key] = 'remote';
    }
    const commit = await syncService.commitWebDavSync(prep.plan!, resolutions, TEST_WEBDAV_CONFIG, {
      encryptionEnabled: true,
      encryptionPassphrase: E2EE_PASSPHRASE,
    });
    expect(commit.success).toBe(true);

    const restored = await lifecycle.exportData({ includeTombstones: true });
    expect(restored.transactions).toHaveLength(baseline.transactions.length);
    expect(restored.accounts).toHaveLength(baseline.accounts.length);
  });
});
