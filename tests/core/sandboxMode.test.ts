import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  isSandboxModeActive,
  getActiveDbName,
  getActiveVaultDbName,
  getScopedStorageKey,
  setSandboxMode,
  DB_NAME_PRODUCTION,
  DB_NAME_SANDBOX,
  VAULT_DB_NAME_PRODUCTION,
  VAULT_DB_NAME_SANDBOX,
  SANDBOX_STORAGE_PREFIX,
} from '../../src/core/db/schema';
import { getSandboxSeedData } from '../../src/core/db/defaultData';

describe('Sandbox Mode and Database Isolation', () => {
  const originalLocation = window.location;
  const reloadSpy = vi.fn();

  beforeEach(() => {
    localStorage.clear();
    reloadSpy.mockClear();
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: {
        ...originalLocation,
        href: 'http://localhost/',
        pathname: '/',
        search: '',
        reload: reloadSpy,
      },
    });
  });

  afterEach(() => {
    localStorage.clear();
    Object.defineProperty(window, 'location', {
      configurable: true,
      writable: true,
      value: originalLocation,
    });
  });

  it('defaults to production database when sandbox mode is off', () => {
    expect(isSandboxModeActive()).toBe(false);
    expect(getActiveDbName()).toBe(DB_NAME_PRODUCTION);
    expect(getActiveVaultDbName()).toBe(VAULT_DB_NAME_PRODUCTION);
    expect(getScopedStorageKey('hamsterstash_prefs_v1')).toBe('hamsterstash_prefs_v1');
  });

  it('activates sandbox mode and targets sandbox database when localStorage flag is set', () => {
    localStorage.setItem('hamsterstash_sandbox_mode', 'true');
    expect(isSandboxModeActive()).toBe(true);
    expect(getActiveDbName()).toBe(DB_NAME_SANDBOX);
    expect(getActiveVaultDbName()).toBe(VAULT_DB_NAME_SANDBOX);
    expect(getScopedStorageKey('hamsterstash_prefs_v1')).toBe(
      `${SANDBOX_STORAGE_PREFIX}hamsterstash_prefs_v1`
    );
  });

  it('sets and removes sandbox mode flags correctly', () => {
    setSandboxMode(true);
    expect(localStorage.getItem('hamsterstash_sandbox_mode')).toBe('true');
    expect(reloadSpy).toHaveBeenCalledTimes(1);

    setSandboxMode(false);
    expect(localStorage.getItem('hamsterstash_sandbox_mode')).toBeNull();
    expect(reloadSpy).toHaveBeenCalledTimes(2);
  });

  it('generates enriched sandbox transactions including amortizations, offsets, loans, and initial balances', () => {
    const { sampleAccounts, sampleTransactions } = getSandboxSeedData('2026-11-22T20:00:00.000Z');
    expect(sampleAccounts.length).toBeGreaterThanOrEqual(4);
    expect(sampleTransactions.length).toBeGreaterThanOrEqual(20);

    const amortized = sampleTransactions.filter((t) => t.ext?.amortize);
    expect(amortized.length).toBeGreaterThanOrEqual(2);

    const offsetTxs = sampleTransactions.filter((t) => t.offsetTransactionId);
    expect(offsetTxs.length).toBeGreaterThanOrEqual(1);

    const loans = sampleTransactions.filter((t) => t.type === 'loan');
    expect(loans.length).toBeGreaterThanOrEqual(2);

    const initialBalances = sampleTransactions.filter((t) => t.note === '初始余额');
    expect(initialBalances.length).toBeGreaterThanOrEqual(2);

    const planned = sampleTransactions.filter((t) => t.isPlanned);
    expect(planned.length).toBeGreaterThanOrEqual(3);
    expect(planned.some((t) => t.id === 'tx_demo_future_rent')).toBe(true);
    expect(planned.some((t) => t.id === 'tx_demo_future_salary')).toBe(true);
  });
});
