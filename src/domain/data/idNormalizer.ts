import type { Account } from '../../types/account';
import type { Category } from '../../types/category';
import type { ExportData, StoredEntity } from '../../types/adapter';
import type { Transaction } from '../../types/transaction';
import { hashString16 } from '../../utils/hash';

const CANONICAL_TX_PREFIX_RE = /^(?:tx|wx|ali|wealth|csv)_.+/;

export function isCanonicalAccountId(id?: string): boolean {
  return Boolean(id && id.startsWith('acct_') && id.length > 5);
}

export function isCanonicalCategoryId(id?: string): boolean {
  return Boolean(id && id.startsWith('cat_') && id.length > 4);
}

export function isCanonicalTransactionId(id?: string): boolean {
  return Boolean(id && CANONICAL_TX_PREFIX_RE.test(id));
}

function allocateDeterministicId(
  prefix: string,
  basePayload: string,
  occurrenceMap: Map<string, number>,
  usedIds: Set<string>
): string {
  let nextId: string;
  do {
    const occurrence = occurrenceMap.get(basePayload) ?? 0;
    occurrenceMap.set(basePayload, occurrence + 1);
    nextId = `${prefix}_${hashString16(`${basePayload}|${occurrence}`)}`;
  } while (usedIds.has(nextId));
  usedIds.add(nextId);
  return nextId;
}

function normalizeSimpleCollection<T extends { id?: string }>(
  items: T[],
  isValid: (id?: string) => boolean,
  prefix: string,
  buildPayload: (item: T) => string
): { items: T[]; idMap: Map<string, string>; changed: boolean } {
  const usedIds = new Set<string>();
  const occurrenceMap = new Map<string, number>();
  const idMap = new Map<string, string>();
  let changed = false;

  for (const item of items) {
    if (isValid(item.id)) usedIds.add(item.id!);
  }

  const nextItems = items.map((item) => {
    if (isValid(item.id)) return item;
    changed = true;
    const newId = allocateDeterministicId(prefix, buildPayload(item), occurrenceMap, usedIds);
    if (item.id) idMap.set(item.id, newId);
    return { ...item, id: newId };
  });

  return { items: nextItems, idMap, changed };
}

function compareCanonicalCategories(a: Category, b: Category): number {
  const aSys = a.isSystem ? 0 : 1;
  const bSys = b.isSystem ? 0 : 1;
  if (aSys !== bSys) return aSys - bSys;
  const aArch = a.isArchived ? 1 : 0;
  const bArch = b.isArchived ? 1 : 0;
  if (aArch !== bArch) return aArch - bArch;
  const aOrder = a.sortOrder ?? Number.MAX_SAFE_INTEGER;
  const bOrder = b.sortOrder ?? Number.MAX_SAFE_INTEGER;
  if (aOrder !== bOrder) return aOrder - bOrder;
  return a.id.localeCompare(b.id);
}

function pickCanonicalCategory(candidates: Category[]): Category {
  return [...candidates].sort(compareCanonicalCategories)[0];
}

function deduplicateCategories(
  categories: Category[]
): { categories: Category[]; dedupIdMap: Map<string, string>; changed: boolean } {
  const activeByKey = new Map<string, Category[]>();
  for (const cat of categories) {
    if ((cat as Category & Partial<StoredEntity>).deletedAt) continue;
    const key = `${cat.type}:${cat.name.trim().toLowerCase()}`;
    const list = activeByKey.get(key);
    if (list) list.push(cat);
    else activeByKey.set(key, [cat]);
  }

  const dedupIdMap = new Map<string, string>();
  const dropIds = new Set<string>();
  for (const group of activeByKey.values()) {
    if (group.length <= 1) continue;
    const winner = pickCanonicalCategory(group);
    for (const item of group) {
      if (item.id !== winner.id) {
        dedupIdMap.set(item.id, winner.id);
        dropIds.add(item.id);
      }
    }
  }

  if (dropIds.size === 0) {
    return { categories, dedupIdMap, changed: false };
  }

  const nextCategories = categories
    .filter((c) => !dropIds.has(c.id))
    .map((c) => (c.parentId && dedupIdMap.has(c.parentId) ? { ...c, parentId: dedupIdMap.get(c.parentId) } : c));

  return { categories: nextCategories, dedupIdMap, changed: true };
}

function resolveFallbackCategoryIdForType(
  txType: 'expense' | 'income',
  sourceCategory: Category | undefined,
  activeCategories: Category[]
): string | undefined {
  const sameType = activeCategories
    .filter((c) => c.type === txType)
    .sort(compareCanonicalCategories);
  if (sameType.length === 0) return undefined;

  if (sourceCategory?.name) {
    const lowerName = sourceCategory.name.trim().toLowerCase();
    const sameNameActive = sameType.find(
      (c) => !c.isArchived && c.name.trim().toLowerCase() === lowerName
    );
    if (sameNameActive) return sameNameActive.id;
    const sameNameAny = sameType.find((c) => c.name.trim().toLowerCase() === lowerName);
    if (sameNameAny) return sameNameAny.id;
  }

  const defaultOtherId = txType === 'income' ? 'cat_other_in' : 'cat_other';
  const defaultOther = sameType.find((c) => c.id === defaultOtherId);
  if (defaultOther) return defaultOther.id;

  const namedOther =
    sameType.find((c) => !c.isArchived && c.name.trim() === '其他') ??
    sameType.find((c) => c.name.trim() === '其他');
  if (namedOther) return namedOther.id;

  return (sameType.find((c) => !c.isArchived) ?? sameType[0]).id;
}

export function normalizeDataIds(data: ExportData): { data: ExportData; changed: boolean } {
  const acctRes = normalizeSimpleCollection<Account>(
    data.accounts || [],
    isCanonicalAccountId,
    'acct',
    (a) => [a.name, a.type, a.currency || 'CNY'].join('|')
  );
  const catRes = normalizeSimpleCollection<Category>(
    data.categories || [],
    isCanonicalCategoryId,
    'cat',
    (c) => [c.name, c.type].join('|')
  );
  const txRes = normalizeSimpleCollection<Transaction>(
    data.transactions || [],
    isCanonicalTransactionId,
    'tx',
    (tx) => [tx.type, tx.amount, tx.date, tx.createdAt || '', tx.accountId, tx.categoryId, tx.note || ''].join('|')
  );
  const pluginRes = normalizeSimpleCollection<StoredEntity>(
    (data.plugins?.data || []) as StoredEntity[],
    (id) => Boolean(id && String(id).trim()),
    'pd',
    (entry) => JSON.stringify(entry)
  );

  const mapId = (map: Map<string, string>, id?: string) => (id ? map.get(id) ?? id : id);
  const mappedAccounts = acctRes.idMap.size
    ? acctRes.items.map((a) =>
        a.repaymentAccountId ? { ...a, repaymentAccountId: mapId(acctRes.idMap, a.repaymentAccountId) } : a
      )
    : acctRes.items;
  const idMappedCategories = catRes.idMap.size
    ? catRes.items.map((c) => (c.parentId ? { ...c, parentId: mapId(catRes.idMap, c.parentId) } : c))
    : catRes.items;
  const dedupRes = deduplicateCategories(idMappedCategories);
  const mappedCategories = dedupRes.categories;

  const activeCategories = mappedCategories.filter(
    (c) => !(c as Category & Partial<StoredEntity>).deletedAt
  );
  const activeCatById = new Map(activeCategories.map((c) => [c.id, c]));

  let txCategoryRepaired = false;
  let txExtRepaired = false;
  const mappedTxs = txRes.items.map((tx) => {
    const nextAcctId = mapId(acctRes.idMap, tx.accountId)!;
    const rawCatId = mapId(dedupRes.dedupIdMap, mapId(catRes.idMap, tx.categoryId))!;
    let nextCatId = rawCatId;

    if (
      !(tx as Transaction & Partial<StoredEntity>).deletedAt &&
      (tx.type === 'expense' || tx.type === 'income') &&
      activeCategories.length > 0
    ) {
      const cat = activeCatById.get(nextCatId);
      if (!cat || cat.type !== tx.type) {
        const repairedId = resolveFallbackCategoryIdForType(tx.type, cat, activeCategories);
        if (repairedId && repairedId !== nextCatId) {
          nextCatId = repairedId;
          txCategoryRepaired = true;
        }
      }
    }

    const nextToAcctId = tx.toAccountId ? mapId(acctRes.idMap, tx.toAccountId) : undefined;
    const nextOffsetId = tx.offsetTransactionId ? mapId(txRes.idMap, tx.offsetTransactionId) : undefined;
    const nextRelatedLoanId = tx.relatedLoanId ? mapId(txRes.idMap, tx.relatedLoanId) : undefined;

    let nextExt = tx.ext;
    if (tx.ext) {
      let extMutated = false;
      const extDraft: Record<string, unknown> = { ...tx.ext };

      if (
        typeof extDraft.autoRepayCreditAccountId === 'string' &&
        acctRes.idMap.has(extDraft.autoRepayCreditAccountId)
      ) {
        extDraft.autoRepayCreditAccountId = acctRes.idMap.get(extDraft.autoRepayCreditAccountId)!;
        extMutated = true;
      }

      const rawOwned = extDraft['owned-items'];
      if (rawOwned && typeof rawOwned === 'object' && !Array.isArray(rawOwned)) {
        const ownedRecord = rawOwned as Record<string, unknown>;
        if (
          'isTrayOpen' in ownedRecord ||
          'createNewItem' in ownedRecord ||
          Object.keys(ownedRecord).length === 0
        ) {
          const cleanedOwned = { ...ownedRecord };
          delete cleanedOwned.isTrayOpen;
          delete cleanedOwned.createNewItem;
          if (Object.keys(cleanedOwned).length === 0) delete extDraft['owned-items'];
          else extDraft['owned-items'] = cleanedOwned;
          extMutated = true;
        }
      }

      if (extMutated) {
        nextExt = Object.keys(extDraft).length > 0 ? extDraft : undefined;
        txExtRepaired = true;
      }
    }

    if (
      nextAcctId === tx.accountId &&
      nextCatId === tx.categoryId &&
      nextToAcctId === tx.toAccountId &&
      nextOffsetId === tx.offsetTransactionId &&
      nextRelatedLoanId === tx.relatedLoanId &&
      nextExt === tx.ext
    ) {
      return tx;
    }

    const nextTx: Transaction = {
      ...tx,
      accountId: nextAcctId,
      categoryId: nextCatId,
      ...(tx.toAccountId ? { toAccountId: nextToAcctId } : {}),
      ...(tx.offsetTransactionId ? { offsetTransactionId: nextOffsetId } : {}),
      ...(tx.relatedLoanId ? { relatedLoanId: nextRelatedLoanId } : {}),
    };
    if (nextExt !== tx.ext) {
      if (nextExt === undefined) delete nextTx.ext;
      else nextTx.ext = nextExt;
    }
    return nextTx;
  });

  const changed =
    acctRes.changed ||
    catRes.changed ||
    txRes.changed ||
    pluginRes.changed ||
    dedupRes.changed ||
    txCategoryRepaired ||
    txExtRepaired;

  if (!changed) {
    return { data, changed: false };
  }

  return {
    changed: true,
    data: {
      ...data,
      accounts: mappedAccounts,
      categories: mappedCategories,
      transactions: mappedTxs,
      plugins: data.plugins ? { ...data.plugins, data: pluginRes.items } : undefined,
    },
  };
}
