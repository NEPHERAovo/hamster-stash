import { openDB, type IDBPDatabase, type IDBPTransaction } from 'idb';
import { DB_VERSION, STORES, getActiveDbName } from '../db/schema';
import type { DataAdapter, IndexQuery, StoredEntity, TransactionAdapter } from '../../types/adapter';

type ReadWriteTx = IDBPTransaction<unknown, string[], 'readwrite'>;

function toIdbKeyQuery(query: IndexQuery): IDBValidKey | IDBKeyRange {
  if (typeof query === 'string' || typeof query === 'number') {
    return query;
  }
  if (query.lower !== undefined && query.upper !== undefined) {
    return IDBKeyRange.bound(query.lower, query.upper);
  }
  if (query.lower !== undefined) {
    return IDBKeyRange.lowerBound(query.lower);
  }
  if (query.upper !== undefined) {
    return IDBKeyRange.upperBound(query.upper);
  }
  throw new Error('Invalid index range query.');
}

export class IndexedDBAdapter implements DataAdapter {
  readonly id = 'indexeddb';
  private db: IDBPDatabase | null = null;
  private dbName: string;
  private hasInitialized = false;
  private initPromise: Promise<void> | null = null;
  private txQueue: Promise<void> = Promise.resolve();

  constructor(dbName?: string) {
    this.dbName = dbName || getActiveDbName();
  }

  async initialize(): Promise<void> {
    if (this.db) return;
    if (!this.initPromise) {
      this.initPromise = (async () => {
        try {
          const createDb = (name: string) =>
            openDB(name, DB_VERSION, {
              upgrade(db, _oldVersion, _newVersion, transaction) {
                const txStore = db.objectStoreNames.contains(STORES.TRANSACTIONS)
                  ? transaction.objectStore(STORES.TRANSACTIONS)
                  : db.createObjectStore(STORES.TRANSACTIONS, { keyPath: 'id' });
                if (!txStore.indexNames.contains('by_date')) {
                  txStore.createIndex('by_date', 'date');
                }
                if (!txStore.indexNames.contains('by_account')) {
                  txStore.createIndex('by_account', 'accountId');
                }
                if (!txStore.indexNames.contains('by_toAccount')) {
                  txStore.createIndex('by_toAccount', 'toAccountId');
                }
                if (!txStore.indexNames.contains('by_category')) {
                  txStore.createIndex('by_category', 'categoryId');
                }
                if (!txStore.indexNames.contains('by_offset')) {
                  txStore.createIndex('by_offset', 'offsetTransactionId');
                }
                if (!txStore.indexNames.contains('by_relatedLoan')) {
                  txStore.createIndex('by_relatedLoan', 'relatedLoanId');
                }
                if (!txStore.indexNames.contains('by_voucherAttachment')) {
                  txStore.createIndex('by_voucherAttachment', 'voucher.attachmentId');
                }
                if (!db.objectStoreNames.contains(STORES.ACCOUNTS)) {
                  const acctStore = db.createObjectStore(STORES.ACCOUNTS, { keyPath: 'id' });
                  acctStore.createIndex('by_sortOrder', 'sortOrder');
                }
                if (!db.objectStoreNames.contains(STORES.CATEGORIES)) {
                  const catStore = db.createObjectStore(STORES.CATEGORIES, { keyPath: 'id' });
                  catStore.createIndex('by_type', 'type');
                  catStore.createIndex('by_sortOrder', 'sortOrder');
                }
                if (!db.objectStoreNames.contains(STORES.PLUGIN_DATA)) {
                  const pDataStore = db.createObjectStore(STORES.PLUGIN_DATA, { keyPath: 'id' });
                  pDataStore.createIndex('by_plugin', 'pluginId');
                  pDataStore.createIndex('by_plugin_collection', ['pluginId', 'collection']);
                }
                if (!db.objectStoreNames.contains(STORES.PLUGIN_SETTINGS)) {
                  db.createObjectStore(STORES.PLUGIN_SETTINGS, { keyPath: 'id' });
                }
                if (!db.objectStoreNames.contains(STORES.ATTACHMENTS)) {
                  db.createObjectStore(STORES.ATTACHMENTS, { keyPath: 'id' });
                }
                if (!db.objectStoreNames.contains(STORES.SETTINGS)) {
                  db.createObjectStore(STORES.SETTINGS, { keyPath: 'id' });
                }
                if (!db.objectStoreNames.contains(STORES.ROLLBACK_SNAPSHOTS)) {
                  db.createObjectStore(STORES.ROLLBACK_SNAPSHOTS, { keyPath: 'id' });
                }
              },
              blocking: () => {
                this.db?.close();
                this.db = null;
              },
            });

          this.db = await createDb(this.dbName);
          this.hasInitialized = true;
        } finally {
          this.initPromise = null;
        }
      })();
    }
    await this.initPromise;
  }

  async destroy(): Promise<void> {
    this.hasInitialized = false;
    if (this.db) {
      this.db.close();
      this.db = null;
    }
  }

  private async ensureDB(): Promise<IDBPDatabase> {
    if (this.db) return this.db;
    if (this.hasInitialized) {
      await this.initialize();
      if (this.db) return this.db;
    }
    throw new Error('IndexedDBAdapter is not initialized. Call initialize() first.');
  }

  private enqueueWrite<T>(fn: () => Promise<T>): Promise<T> {
    const nextRun = this.txQueue.then(fn, fn);
    this.txQueue = nextRun.then(
      () => undefined,
      () => undefined
    );
    return nextRun;
  }

  async get<T extends StoredEntity>(store: string, id: string): Promise<T | null> {
    const db = await this.ensureDB();
    const item = await db.get(store, id);
    return (item as T) ?? null;
  }

  async getAll<T extends StoredEntity>(store: string): Promise<T[]> {
    const db = await this.ensureDB();
    return (await db.getAll(store)) as T[];
  }

  async getAllByIndex<T extends StoredEntity>(
    store: string,
    indexName: string,
    query: IndexQuery
  ): Promise<T[]> {
    const db = await this.ensureDB();
    return (await db.getAllFromIndex(store, indexName, toIdbKeyQuery(query))) as T[];
  }

  async put<T extends StoredEntity>(store: string, entity: T): Promise<void> {
    await this.enqueueWrite(async () => {
      const db = await this.ensureDB();
      await db.put(store, entity);
    });
  }

  async remove(store: string, id: string): Promise<void> {
    await this.enqueueWrite(async () => {
      const db = await this.ensureDB();
      await db.delete(store, id);
    });
  }

  async clearStore(store: string): Promise<void> {
    await this.enqueueWrite(async () => {
      const db = await this.ensureDB();
      await db.clear(store);
    });
  }

  async clearAll(): Promise<void> {
    await this.enqueueWrite(async () => {
      const db = await this.ensureDB();
      const storesToClear = Object.values(STORES);
      const tx = db.transaction(storesToClear, 'readwrite');
      for (const storeName of storesToClear) {
        await tx.objectStore(storeName).clear();
      }
      await tx.done;
    });
  }

  async replaceAll(entries: Record<string, StoredEntity[]>): Promise<void> {
    const storeNames = Object.keys(entries);
    if (storeNames.length === 0) return;

    await this.enqueueWrite(async () => {
      const db = await this.ensureDB();
      const idbTx = db.transaction(storeNames, 'readwrite') as unknown as ReadWriteTx;
      const ops: Promise<unknown>[] = [];
      try {
        for (const storeName of storeNames) {
          const store = idbTx.objectStore(storeName);
          ops.push(store.clear());
          for (const item of entries[storeName]) {
            ops.push(store.put(item));
          }
        }
        await Promise.all(ops);
        await idbTx.done;
      } catch (err) {
        try {
          idbTx.abort();
        } catch {
          void 0;
        }
        throw err;
      }
    });
  }

  async runInTransaction<T>(
    stores: string[],
    fn: (tx: TransactionAdapter) => Promise<T>
  ): Promise<T> {
    const execute = async (): Promise<T> => {
      const db = await this.ensureDB();
      const idbTx = db.transaction(stores, 'readwrite') as unknown as ReadWriteTx;
      const allowedStores = new Set(stores);
      const resolveStore = (store: string) => {
        if (!allowedStores.has(store)) {
          throw new Error(`Store ${store} is not included in active transaction.`);
        }
        return idbTx.objectStore(store);
      };
      const txAdapter: TransactionAdapter = {
        get: async <E extends StoredEntity>(store: string, id: string) => {
          const item = await resolveStore(store).get(id);
          return (item as E) ?? null;
        },
        getAll: async <E extends StoredEntity>(store: string) => {
          return (await resolveStore(store).getAll()) as E[];
        },
        getAllByIndex: async <E extends StoredEntity>(
          store: string,
          indexName: string,
          query: IndexQuery
        ) => {
          return (await resolveStore(store).index(indexName).getAll(toIdbKeyQuery(query))) as E[];
        },
        put: async <E extends StoredEntity>(store: string, entity: E) => {
          await resolveStore(store).put(entity);
        },
        remove: async (store: string, id: string) => {
          await resolveStore(store).delete(id);
        },
        clearStore: async (store: string) => {
          await resolveStore(store).clear();
        },
      };

      try {
        const result = await fn(txAdapter);
        await idbTx.done;
        return result;
      } catch (err) {
        try {
          idbTx.abort();
        } catch {
          void 0;
        }
        throw err;
      }
    };

    const nextRun = this.txQueue.then(execute, execute);
    this.txQueue = nextRun.then(
      () => undefined,
      () => undefined
    );
    return nextRun;
  }
}
