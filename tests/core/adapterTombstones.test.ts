import { describe, it, expect, beforeEach } from 'vitest';
import { MemoryAdapter } from '../../src/core/adapters/MemoryAdapter';
import { IndexedDBAdapter } from '../../src/core/adapters/IndexedDBAdapter';
import { TransactionRepository } from '../../src/core/repositories/TransactionRepository';
import { AccountRepository } from '../../src/core/repositories/AccountRepository';
import { SettingsRepository } from '../../src/core/repositories/SettingsRepository';
import { DataLifecycleService } from '../../src/domain/data/dataLifecycleService';
import { STORES } from '../../src/core/db/schema';
import type { Transaction } from '../../src/types/transaction';

describe('Repository soft-delete tombstones and adapter transactions', () => {
  let adapter: MemoryAdapter;
  let txRepo: TransactionRepository;
  let acctRepo: AccountRepository;
  let settingsRepo: SettingsRepository;
  let lifecycle: DataLifecycleService;

  beforeEach(async () => {
    adapter = new MemoryAdapter();
    await adapter.initialize();
    txRepo = new TransactionRepository(adapter);
    acctRepo = new AccountRepository(adapter);
    settingsRepo = new SettingsRepository(adapter);
    lifecycle = new DataLifecycleService(adapter);
  });

  it('writes deletedAt tombstone on delete and hides it from findById and findAll', async () => {
    const created = await txRepo.create({
      id: 'tx_soft_1',
      type: 'expense',
      amount: 5000,
      accountId: 'acct_1',
      categoryId: 'cat_shop',
      date: '2026-11-25',
    });

    await txRepo.delete(created.id);

    expect(await txRepo.findById(created.id)).toBeNull();
    expect(await txRepo.findAll()).toHaveLength(0);

    const standardExport = await lifecycle.exportData();
    expect(standardExport.transactions).toHaveLength(0);

    const syncExport = await lifecycle.exportData({ includeTombstones: true });
    expect(syncExport.transactions).toHaveLength(1);
    expect(syncExport.transactions[0].id).toBe('tx_soft_1');
    expect((syncExport.transactions[0] as unknown as { deletedAt?: string }).deletedAt).toBeTruthy();
  });

  it('rejects updates to soft-deleted entities and supports re-creating with same id without tombstone', async () => {
    const created = await txRepo.create({
      id: 'tx_soft_2',
      type: 'expense',
      amount: 1200,
      accountId: 'acct_1',
      categoryId: 'cat_food',
      date: '2026-11-25',
    });

    await txRepo.delete(created.id);

    await expect(
      txRepo.update(created.id, { amount: 2000 })
    ).rejects.toThrow();

    const recreated = await txRepo.create({
      id: 'tx_soft_2',
      type: 'expense',
      amount: 3000,
      accountId: 'acct_1',
      categoryId: 'cat_food',
      date: '2026-11-25',
    });

    expect((recreated as unknown as { deletedAt?: string }).deletedAt).toBeUndefined();
    expect(await txRepo.findById('tx_soft_2')).not.toBeNull();
  });

  it('physically deletes entities in non-tombstone repositories and rolls back failed transactions', async () => {
    await settingsRepo.saveSetting('sample_setting', { flag: true });
    expect(await settingsRepo.findById('sample_setting')).not.toBeNull();
    await settingsRepo.delete('sample_setting');
    expect(await settingsRepo.findById('sample_setting')).toBeNull();
    expect(await adapter.get(STORES.SETTINGS, 'sample_setting')).toBeNull();

    await acctRepo.create({
      id: 'acct_tx_1',
      name: 'Wallet',
      type: 'savings',
      balance: 10000,
      currency: 'CNY',
      icon: 'wallet',
      sortOrder: 1,
    });

    await expect(
      adapter.runInTransaction([STORES.ACCOUNTS, STORES.TRANSACTIONS], async (tx) => {
        const scopedAcctRepo = acctRepo.withTransaction(tx);
        await scopedAcctRepo.adjustBalance('acct_tx_1', -2500);
        expect((await acctRepo.findById('acct_tx_1'))?.balance).toBe(10000);
        await expect(tx.get(STORES.SETTINGS, 'sample_setting')).rejects.toThrow(
          'Store settings is not included in active transaction.'
        );
        throw new Error('simulated failure');
      })
    ).rejects.toThrow('simulated failure');

    const acctAfter = await acctRepo.findById('acct_tx_1');
    expect(acctAfter?.balance).toBe(10000);
    const rawTxs = await adapter.getAll<Transaction>(STORES.TRANSACTIONS);
    expect(rawTxs).toHaveLength(0);
  });

  it('allows concurrent reads on unrelated stores during an active transaction and serializes concurrent transactions', async () => {
    await settingsRepo.saveSetting('sample_setting', { flag: true });

    let releaseFirstTx!: () => void;
    const firstTxGate = new Promise<void>((resolve) => {
      releaseFirstTx = resolve;
    });
    const events: string[] = [];

    const tx1 = adapter.runInTransaction([STORES.ACCOUNTS, STORES.TRANSACTIONS], async () => {
      events.push('tx1:start');
      await firstTxGate;
      events.push('tx1:end');
    });

    const tx2 = adapter.runInTransaction([STORES.ACCOUNTS], async () => {
      events.push('tx2:start');
    });

    const concurrentSetting = await adapter.get(STORES.SETTINGS, 'sample_setting');
    expect(concurrentSetting).not.toBeNull();

    releaseFirstTx();
    await Promise.all([tx1, tx2]);
    expect(events).toEqual(['tx1:start', 'tx1:end', 'tx2:start']);

    const idbAdapter = new IndexedDBAdapter('test_concurrency_db');
    const storeRecords: Record<string, Map<string, Record<string, unknown>>> = {
      [STORES.ACCOUNTS]: new Map(),
      [STORES.PLUGIN_SETTINGS]: new Map([
        ['owned-items', { id: 'owned-items', settings: { enabled: true }, createdAt: '', updatedAt: '' }],
      ]),
    };

    const fakeDb = {
      get: async (store: string, id: string) => storeRecords[store]?.get(id),
      getAll: async (store: string) => Array.from(storeRecords[store]?.values() ?? []),
      put: async (store: string, entity: { id: string }) => {
        storeRecords[store]?.set(entity.id, entity);
      },
      delete: async (store: string, id: string) => {
        storeRecords[store]?.delete(id);
      },
      clear: async (store: string) => {
        storeRecords[store]?.clear();
      },
      transaction: (stores: string[]) => {
        const allowed = new Set(stores);
        return {
          objectStore: (store: string) => {
            if (!allowed.has(store)) {
              throw new Error(`Unexpected store ${store}`);
            }
            return {
              get: async (id: string) => storeRecords[store]?.get(id),
              getAll: async () => Array.from(storeRecords[store]?.values() ?? []),
              put: async (entity: { id: string }) => {
                storeRecords[store]?.set(entity.id, entity);
              },
              delete: async (id: string) => {
                storeRecords[store]?.delete(id);
              },
              clear: async () => {
                storeRecords[store]?.clear();
              },
            };
          },
          done: Promise.resolve(),
          abort: () => undefined,
        };
      },
      close: () => undefined,
    };

    (idbAdapter as unknown as { db: unknown }).db = fakeDb;

    let releaseIdbTx!: () => void;
    const idbGate = new Promise<void>((resolve) => {
      releaseIdbTx = resolve;
    });
    const idbEvents: string[] = [];

    const idbTx1 = idbAdapter.runInTransaction([STORES.ACCOUNTS], async () => {
      idbEvents.push('tx1:start');
      await idbGate;
      idbEvents.push('tx1:end');
    });
    const directPut = idbAdapter
      .put(STORES.PLUGIN_SETTINGS, {
        id: 'direct_put',
        createdAt: '',
        updatedAt: '',
      })
      .then(() => {
        idbEvents.push('put:done');
      });
    const idbTx2 = idbAdapter.runInTransaction([STORES.ACCOUNTS], async () => {
      idbEvents.push('tx2:start');
      return 'second';
    });

    const pluginSetting = await idbAdapter.get(STORES.PLUGIN_SETTINGS, 'owned-items');
    expect(pluginSetting).toMatchObject({ id: 'owned-items', settings: { enabled: true } });

    releaseIdbTx();
    const [, , secondRes] = await Promise.all([idbTx1, directPut, idbTx2]);
    expect(secondRes).toBe('second');
    expect(idbEvents).toEqual(['tx1:start', 'tx1:end', 'put:done', 'tx2:start']);
  });
});
