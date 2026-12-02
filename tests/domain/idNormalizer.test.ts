import { describe, it, expect } from 'vitest';
import {
  isCanonicalAccountId,
  isCanonicalCategoryId,
  isCanonicalTransactionId,
  normalizeDataIds,
} from '../../src/domain/data/idNormalizer';
import { MemoryAdapter } from '../../src/core/adapters/MemoryAdapter';
import { CoreContext } from '../../src/core';
import { STORES } from '../../src/core/db/schema';
import type { ExportData } from '../../src/types/adapter';

describe('Canonical ID Normalizer', () => {
  it('validates canonical prefixes and rejects non-canonical IDs', () => {
    expect(isCanonicalAccountId('acct_default')).toBe(true);
    expect(isCanonicalAccountId('id_123')).toBe(false);
    expect(isCanonicalCategoryId('cat_food')).toBe(true);
    expect(isCanonicalCategoryId('food')).toBe(false);

    expect(isCanonicalTransactionId('tx_123')).toBe(true);
    expect(isCanonicalTransactionId('wx_4200001')).toBe(true);
    expect(isCanonicalTransactionId('ali_20261111_abc')).toBe(true);
    expect(isCanonicalTransactionId('wealth_ali_2026-11_a1b2c3d4')).toBe(true);
    expect(isCanonicalTransactionId('csv_elephant_0123456789abcdef')).toBe(true);

    expect(isCanonicalTransactionId('id_1732000000')).toBe(false);
    expect(isCanonicalTransactionId('')).toBe(false);
  });

  it('converts missing or non-canonical IDs directly to canonical prefixes and cascades all FKs deterministically', () => {
    const raw: ExportData = {
      version: '4.0.0',
      exportedAt: '2026-11-26T00:00:00.000Z',
      accounts: [
        {
          id: 'old_bank',
          name: '招商银行',
          type: 'savings',
          balance: 10000,
          currency: 'CNY',
          icon: 'landmark',
          sortOrder: 1,
          createdAt: '',
          updatedAt: '',
        },
        {
          id: 'old_credit',
          name: '招商信用卡',
          type: 'credit',
          balance: -2000,
          repaymentAccountId: 'old_bank',
          currency: 'CNY',
          icon: 'credit-card',
          sortOrder: 2,
          createdAt: '',
          updatedAt: '',
        },
      ],
      categories: [
        {
          id: 'custom_parent',
          name: '居家',
          type: 'expense',
          icon: 'house',
          color: 'var(--cat-home)',
          sortOrder: 1,
          createdAt: '',
          updatedAt: '',
        },
        {
          id: 'custom_child',
          name: '水电煤',
          type: 'expense',
          parentId: 'custom_parent',
          icon: 'house',
          color: 'var(--cat-home)',
          sortOrder: 2,
          createdAt: '',
          updatedAt: '',
        },
      ],
      transactions: [
        {
          id: 'id_1732_aa_host',
          type: 'expense',
          amount: 10000,
          accountId: 'old_credit',
          categoryId: 'custom_child',
          date: '2026-11-20',
          note: '聚餐垫付',
          createdAt: '2026-11-20T12:00:00.000Z',
          updatedAt: '2026-11-20T12:00:00.000Z',
        },
        {
          id: 'id_1732_aa_offset',
          type: 'income',
          amount: 5000,
          accountId: 'old_bank',
          toAccountId: 'old_credit',
          categoryId: 'cat_other_in',
          offsetTransactionId: 'id_1732_aa_host',
          date: '2026-11-21',
          ext: { autoRepayCreditAccountId: 'old_credit' },
          createdAt: '2026-11-21T09:00:00.000Z',
          updatedAt: '2026-11-21T09:00:00.000Z',
        },
      ],
      settings: {},
      plugins: {
        data: [{ name: 'Desk Lamp' } as unknown as { id: string }],
        settings: {},
      },
    };

    const firstPass = normalizeDataIds(raw);
    expect(firstPass.changed).toBe(true);

    const [bank, credit] = firstPass.data.accounts;
    expect(bank.id).toMatch(/^acct_[0-9a-f]{16}$/);
    expect(credit.id).toMatch(/^acct_[0-9a-f]{16}$/);
    expect(credit.repaymentAccountId).toBe(bank.id);

    const [parentCat, childCat] = firstPass.data.categories;
    expect(parentCat.id).toMatch(/^cat_[0-9a-f]{16}$/);
    expect(childCat.id).toMatch(/^cat_[0-9a-f]{16}$/);
    expect(childCat.parentId).toBe(parentCat.id);

    const [aaHost, aaOffset] = firstPass.data.transactions;
    expect(aaHost.id).toMatch(/^tx_[0-9a-f]{16}$/);
    expect(aaHost.accountId).toBe(credit.id);
    expect(aaHost.categoryId).toBe(childCat.id);

    expect(aaOffset.id).toMatch(/^tx_[0-9a-f]{16}$/);
    expect(aaOffset.accountId).toBe(bank.id);
    expect(aaOffset.toAccountId).toBe(credit.id);
    expect(aaOffset.offsetTransactionId).toBe(aaHost.id);
    expect(aaOffset.ext?.autoRepayCreditAccountId).toBe(credit.id);

    expect(firstPass.data.plugins?.data[0].id).toMatch(/^pd_[0-9a-f]{16}$/);

    const repeatPass = normalizeDataIds(raw);
    expect(repeatPass.data).toEqual(firstPass.data);

    const idempotentPass = normalizeDataIds(firstPass.data);
    expect(idempotentPass.changed).toBe(false);
    expect(idempotentPass.data).toBe(firstPass.data);
  });

  it('auto-normalizes non-canonical DB records during CoreContext.init() and clears stale sync base', async () => {
    const adapter = new MemoryAdapter();
    await adapter.initialize();
    await adapter.put(STORES.ACCOUNTS, {
      id: 'id_old_acct',
      name: '零花钱',
      type: 'savings',
      balance: 5000,
      currency: 'CNY',
      icon: 'wallet',
      sortOrder: 1,
      createdAt: '',
      updatedAt: '',
    });
    await adapter.put(STORES.TRANSACTIONS, {
      id: 'id_old_tx',
      type: 'expense',
      amount: 1200,
      accountId: 'id_old_acct',
      categoryId: 'cat_food',
      date: '2026-11-20',
      createdAt: '2026-11-20T10:00:00.000Z',
      updatedAt: '2026-11-20T10:00:00.000Z',
    });
    await adapter.put(STORES.SETTINGS, {
      id: 'webdav_sync_base',
      createdAt: '',
      updatedAt: '',
      snapshot: {},
    });

    const ctx = new CoreContext(adapter);
    await ctx.init();

    const accts = await ctx.acctRepo.findAll();
    const migratedAcct = accts.find((a) => a.name === '零花钱');
    expect(migratedAcct).toBeDefined();
    expect(migratedAcct!.id).toMatch(/^acct_[0-9a-f]{16}$/);
    expect(await ctx.acctRepo.getRawById('id_old_acct')).toBeNull();

    const txs = await ctx.txRepo.findAll();
    expect(txs).toHaveLength(1);
    expect(txs[0].id).toMatch(/^tx_[0-9a-f]{16}$/);
    expect(txs[0].accountId).toBe(migratedAcct!.id);
    expect(await ctx.txRepo.getRawById('id_old_tx')).toBeNull();

    const staleBase = await ctx.settingsRepo.getSetting('webdav_sync_base');
    expect(staleBase).toBeNull();
  });

  it('deduplicates same-type categories and repairs cross-type or orphaned transaction categoryIds deterministically', () => {
    const polluted: ExportData = {
      version: '4.0.0',
      exportedAt: '2026-11-26T00:00:00.000Z',
      accounts: [
        {
          id: 'acct_default',
          name: '默认账户',
          type: 'savings',
          balance: 10000,
          currency: 'CNY',
          icon: 'wallet',
          sortOrder: 1,
          createdAt: '',
          updatedAt: '',
        },
      ],
      categories: [
        {
          id: 'cat_other',
          name: '其他',
          type: 'expense',
          icon: 'squares-four',
          color: 'var(--cat-edu)',
          sortOrder: 8,
          isSystem: true,
          isArchived: false,
          createdAt: '',
          updatedAt: '',
        },
        {
          id: 'cat_dup_other',
          name: '其他',
          type: 'expense',
          icon: 'squares-four',
          color: 'var(--cat-edu)',
          sortOrder: 99,
          isSystem: false,
          isArchived: false,
          createdAt: '',
          updatedAt: '',
        },
        {
          id: 'cat_other_in',
          name: '其他',
          type: 'income',
          icon: 'squares-four',
          color: 'var(--ink-secondary)',
          sortOrder: 8,
          isSystem: true,
          isArchived: false,
          createdAt: '',
          updatedAt: '',
        },
      ],
      transactions: [
        {
          id: 'tx_exp_wrong_type',
          type: 'expense',
          amount: 1200,
          accountId: 'acct_default',
          categoryId: 'cat_other_in',
          date: '2026-11-20',
          createdAt: '2026-11-20T10:00:00.000Z',
          updatedAt: '2026-11-20T10:00:00.000Z',
        },
        {
          id: 'tx_exp_dup_cat',
          type: 'expense',
          amount: 800,
          accountId: 'acct_default',
          categoryId: 'cat_dup_other',
          date: '2026-11-21',
          createdAt: '2026-11-21T10:00:00.000Z',
          updatedAt: '2026-11-21T10:00:00.000Z',
        },
        {
          id: 'tx_inc_wrong_type',
          type: 'income',
          amount: 5000,
          accountId: 'acct_default',
          categoryId: 'cat_other',
          date: '2026-11-22',
          createdAt: '2026-11-22T10:00:00.000Z',
          updatedAt: '2026-11-22T10:00:00.000Z',
        },
        {
          id: 'tx_exp_orphan',
          type: 'expense',
          amount: 300,
          accountId: 'acct_default',
          categoryId: 'cat_nonexistent',
          date: '2026-11-23',
          createdAt: '2026-11-23T10:00:00.000Z',
          updatedAt: '2026-11-23T10:00:00.000Z',
        },
      ],
      settings: {},
    };

    const first = normalizeDataIds(polluted);
    expect(first.changed).toBe(true);
    expect(first.data.categories.map((c) => c.id)).toEqual(['cat_other', 'cat_other_in']);
    expect(first.data.transactions.find((t) => t.id === 'tx_exp_wrong_type')?.categoryId).toBe('cat_other');
    expect(first.data.transactions.find((t) => t.id === 'tx_exp_dup_cat')?.categoryId).toBe('cat_other');
    expect(first.data.transactions.find((t) => t.id === 'tx_inc_wrong_type')?.categoryId).toBe('cat_other_in');
    expect(first.data.transactions.find((t) => t.id === 'tx_exp_orphan')?.categoryId).toBe('cat_other');

    const second = normalizeDataIds(first.data);
    expect(second.changed).toBe(false);
    expect(second.data).toBe(first.data);
  });
});
