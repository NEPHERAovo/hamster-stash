import type { DataAdapter, IndexQuery, StoredEntity, TransactionAdapter } from '../../types/adapter';

const INDEX_KEY_PATHS: Record<string, string> = {
  by_date: 'date',
  by_account: 'accountId',
  by_toAccount: 'toAccountId',
  by_category: 'categoryId',
  by_offset: 'offsetTransactionId',
  by_relatedLoan: 'relatedLoanId',
  by_voucherAttachment: 'voucher.attachmentId',
  by_sortOrder: 'sortOrder',
  by_type: 'type',
  by_plugin: 'pluginId',
};

function getNestedValue(entity: StoredEntity, keyPath: string): unknown {
  let cursor: unknown = entity;
  for (const part of keyPath.split('.')) {
    if (cursor === null || cursor === undefined || typeof cursor !== 'object') {
      return undefined;
    }
    cursor = (cursor as Record<string, unknown>)[part];
  }
  return cursor;
}

function matchesIndexQuery(value: unknown, query: IndexQuery): boolean {
  if (value === undefined || value === null) return false;
  if (typeof query === 'string' || typeof query === 'number') {
    return value === query;
  }
  if (typeof value !== 'string' && typeof value !== 'number') return false;
  if (query.lower !== undefined && value < query.lower) return false;
  if (query.upper !== undefined && value > query.upper) return false;
  return true;
}

function filterByIndex<E extends StoredEntity>(
  map: Map<string, StoredEntity>,
  indexName: string,
  query: IndexQuery
): E[] {
  const keyPath = INDEX_KEY_PATHS[indexName];
  if (!keyPath) {
    throw new Error(`Unknown index ${indexName}.`);
  }
  const results: E[] = [];
  for (const item of map.values()) {
    if (matchesIndexQuery(getNestedValue(item, keyPath), query)) {
      results.push(structuredClone(item) as E);
    }
  }
  return results;
}

export class MemoryAdapter implements DataAdapter {
  readonly id = 'memory';
  private collections = new Map<string, Map<string, StoredEntity>>();
  private txQueue: Promise<void> = Promise.resolve();

  async initialize(): Promise<void> {}

  async destroy(): Promise<void> {
    this.collections.clear();
  }

  private getCollection(name: string): Map<string, StoredEntity> {
    let col = this.collections.get(name);
    if (!col) {
      col = new Map();
      this.collections.set(name, col);
    }
    return col;
  }

  async get<T extends StoredEntity>(store: string, id: string): Promise<T | null> {
    const item = this.getCollection(store).get(id);
    if (!item) return null;
    return structuredClone(item) as T;
  }

  async getAll<T extends StoredEntity>(store: string): Promise<T[]> {
    return Array.from(this.getCollection(store).values()).map(
      (item) => structuredClone(item) as T
    );
  }

  async getAllByIndex<T extends StoredEntity>(
    store: string,
    indexName: string,
    query: IndexQuery
  ): Promise<T[]> {
    return filterByIndex<T>(this.getCollection(store), indexName, query);
  }

  async put<T extends StoredEntity>(store: string, entity: T): Promise<void> {
    this.getCollection(store).set(entity.id, structuredClone(entity));
  }

  async remove(store: string, id: string): Promise<void> {
    this.getCollection(store).delete(id);
  }

  async clearStore(store: string): Promise<void> {
    this.collections.get(store)?.clear();
  }

  async clearAll(): Promise<void> {
    this.collections.clear();
  }

  async replaceAll(entries: Record<string, StoredEntity[]>): Promise<void> {
    const storeNames = Object.keys(entries);
    if (storeNames.length === 0) return;

    await this.runInTransaction(storeNames, async (tx) => {
      for (const storeName of storeNames) {
        await tx.clearStore(storeName);
        for (const item of entries[storeName]) {
          await tx.put(storeName, item);
        }
      }
    });
  }

  async runInTransaction<T>(
    stores: string[],
    fn: (tx: TransactionAdapter) => Promise<T>
  ): Promise<T> {
    const execute = async (): Promise<T> => {
      const allowedStores = new Set(stores);
      const staged = new Map<string, Map<string, StoredEntity>>();
      for (const store of stores) {
        const cloneMap = new Map<string, StoredEntity>();
        const existing = this.collections.get(store);
        if (existing) {
          for (const [k, v] of existing.entries()) {
            cloneMap.set(k, structuredClone(v));
          }
        }
        staged.set(store, cloneMap);
      }

      const resolveStaged = (store: string): Map<string, StoredEntity> => {
        if (!allowedStores.has(store)) {
          throw new Error(`Store ${store} is not included in active transaction.`);
        }
        return staged.get(store)!;
      };

      const txAdapter: TransactionAdapter = {
        get: async <E extends StoredEntity>(store: string, id: string) => {
          const item = resolveStaged(store).get(id);
          return item ? (structuredClone(item) as E) : null;
        },
        getAll: async <E extends StoredEntity>(store: string) => {
          return Array.from(resolveStaged(store).values()).map(
            (item) => structuredClone(item) as E
          );
        },
        getAllByIndex: async <E extends StoredEntity>(
          store: string,
          indexName: string,
          query: IndexQuery
        ) => {
          return filterByIndex<E>(resolveStaged(store), indexName, query);
        },
        put: async <E extends StoredEntity>(store: string, entity: E) => {
          resolveStaged(store).set(entity.id, structuredClone(entity));
        },
        remove: async (store: string, id: string) => {
          resolveStaged(store).delete(id);
        },
        clearStore: async (store: string) => {
          resolveStaged(store).clear();
        },
      };

      const result = await fn(txAdapter);
      for (const [store, col] of staged.entries()) {
        this.collections.set(store, col);
      }
      return result;
    };

    const nextRun = this.txQueue.then(execute, execute);
    this.txQueue = nextRun.then(
      () => undefined,
      () => undefined
    );
    return nextRun;
  }
}
