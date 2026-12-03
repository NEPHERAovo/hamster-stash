import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { CoreContext } from '../../src/core';
import { MemoryAdapter } from '../../src/core/adapters/MemoryAdapter';
import {
  clampDayInMonth,
  enumerateDueRepaymentCycles,
  resolveStatementEndDate,
} from '../../src/domain/finance/creditAutoRepay';

describe('Credit Auto-Repay Logic & Service', () => {
  let core: CoreContext;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-15T12:00:00'));
    core = new CoreContext(new MemoryAdapter());
    await core.init();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('resolves statement cutoff dates and clamps month-end days accurately', () => {
    expect(clampDayInMonth('2026-02', 31)).toBe('2026-02-28');
    expect(clampDayInMonth('2024-02', 31)).toBe('2024-02-29');

    // Same-month cycle: billingDay 1, repaymentDay 10 -> Dec 10 repays up to Dec 1
    expect(resolveStatementEndDate('2026-12', 1, 10)).toBe('2026-12-01');

    // Cross-month cycle: billingDay 20, repaymentDay 10 -> Dec 10 repays up to Nov 20
    expect(resolveStatementEndDate('2026-12', 20, 10)).toBe('2026-11-20');

    expect(
      enumerateDueRepaymentCycles({
        billingDay: 1,
        repaymentDay: 10,
        enabledFrom: '2026-12-02',
        asOfDate: '2027-02-15',
      })
    ).toEqual([
      { repayDate: '2026-12-10', statementEndDate: '2026-12-01' },
      { repayDate: '2027-01-10', statementEndDate: '2027-01-01' },
      { repayDate: '2027-02-10', statementEndDate: '2027-02-01' },
    ]);
  });

  it('excludes post-statement expenses on 2nd when billingDay is 1 and repaymentDay is 10, and backfills using original repaymentDate', async () => {
    const debit = await core.acctService.createAccount({
      name: '工资卡',
      type: 'savings',
      initialBalance: 50000,
    });

    const credit = await core.acctService.createAccount({
      name: '花呗',
      type: 'credit',
      billingDay: 1,
      repaymentDay: 10,
      repaymentAccountId: debit.id,
      autoRepay: true,
      autoRepayEnabledAt: '2026-11-25',
    });

    // Billed expense before Dec 1 statement
    await core.txService.recordTransaction({
      type: 'expense',
      amount: 80000,
      accountId: credit.id,
      categoryId: 'cat_food',
      date: '2026-11-28',
      note: '11月餐饮',
    });

    // Unbilled expense on Dec 2 (after Dec 1 billingDay)
    await core.txService.recordTransaction({
      type: 'expense',
      amount: 30000,
      accountId: credit.id,
      categoryId: 'cat_food',
      date: '2026-12-02',
      note: '12月2日消费',
    });

    // User opens app late on Dec 15 -> catches up Dec 10 repayment for only the billed 80000
    const res1 = await core.creditAutoRepayService.runAutoRepayIfNeeded('2026-12-15');
    expect(res1.createdCount).toBe(1);
    expect(res1.createdTransactions[0]).toMatchObject({
      type: 'transfer',
      amount: 80000,
      accountId: debit.id,
      toAccountId: credit.id,
      date: '2026-12-10',
    });

    // Debit balance allowed to go negative (50000 - 80000 = -30000); Credit retains only Dec 2 unbilled debt (-30000)
    expect((await core.acctRepo.findById(debit.id))?.balance).toBe(-30000);
    expect((await core.acctRepo.findById(credit.id))?.balance).toBe(-30000);

    // Running again is strictly idempotent
    const resDup = await core.creditAutoRepayService.runAutoRepayIfNeeded('2026-12-15');
    expect(resDup.createdCount).toBe(0);

    // Next cycle Jan 10 settles the Dec 2 expense
    const res2 = await core.creditAutoRepayService.runAutoRepayIfNeeded('2027-01-10');
    expect(res2.createdCount).toBe(1);
    expect(res2.createdTransactions[0]).toMatchObject({
      amount: 30000,
      date: '2027-01-10',
    });
    expect((await core.acctRepo.findById(credit.id))?.balance).toBe(0);
  });

  it('handles cross-month billing cycles (billingDay 20, repaymentDay 10) and partial manual repayments', async () => {
    const debit = await core.acctService.createAccount({
      name: '招行储蓄卡',
      type: 'savings',
      initialBalance: 500000,
    });

    const credit = await core.acctService.createAccount({
      name: '招行信用卡',
      type: 'credit',
      billingDay: 20,
      repaymentDay: 10,
      repaymentAccountId: debit.id,
      autoRepay: true,
      autoRepayEnabledAt: '2026-12-01',
    });

    // Included in Nov 20 statement
    await core.txService.recordTransaction({
      type: 'expense',
      amount: 120000,
      accountId: credit.id,
      categoryId: 'cat_shop',
      date: '2026-11-18',
    });

    // Excluded (after Nov 20 statement)
    await core.txService.recordTransaction({
      type: 'expense',
      amount: 45000,
      accountId: credit.id,
      categoryId: 'cat_food',
      date: '2026-12-02',
    });

    // Manual partial repayment of 50000 on Dec 5
    await core.txService.recordTransaction({
      type: 'transfer',
      amount: 50000,
      accountId: debit.id,
      toAccountId: credit.id,
      categoryId: 'cat_transfer',
      date: '2026-12-05',
    });

    const res = await core.creditAutoRepayService.runAutoRepayIfNeeded('2026-12-10');
    expect(res.createdCount).toBe(1);
    expect(res.createdTransactions[0].amount).toBe(70000);
    expect(res.createdTransactions[0].date).toBe('2026-12-10');

    // Remaining credit balance is only Dec 2 unbilled expense (-45000)
    expect((await core.acctRepo.findById(credit.id))?.balance).toBe(-45000);

    // If user deletes the generated auto-repay tx, it must not recreate for the same cycle
    await core.txService.deleteTransaction(res.createdTransactions[0].id);
    const resAfterDelete = await core.creditAutoRepayService.runAutoRepayIfNeeded('2026-12-12');
    expect(resAfterDelete.createdCount).toBe(0);
  });

  it('bounds auto-repay backfill lookback within tombstone TTL so purged historical cycles never resurrect', async () => {
    const debit = await core.acctService.createAccount({
      name: '工资卡',
      type: 'savings',
      initialBalance: 500000,
    });
    const credit = await core.acctService.createAccount({
      name: '信用卡',
      type: 'credit',
      billingDay: 1,
      repaymentDay: 10,
      repaymentAccountId: debit.id,
      autoRepay: true,
      autoRepayEnabledAt: '2026-01-01',
    });

    await core.txService.recordTransaction({
      type: 'expense',
      amount: 10000,
      accountId: credit.id,
      categoryId: 'cat_food',
      date: '2026-01-15',
    });

    const res = await core.creditAutoRepayService.runAutoRepayIfNeeded('2026-12-15');
    for (const tx of res.createdTransactions) {
      expect(tx.date >= '2026-09-21').toBe(true);
    }
  });

  it('ignores planned future transactions when computing auto-repay due amount', async () => {
    const debit = await core.acctService.createAccount({
      name: '工资卡',
      type: 'savings',
      initialBalance: 500000,
    });
    const credit = await core.acctService.createAccount({
      name: '信用卡',
      type: 'credit',
      billingDay: 1,
      repaymentDay: 10,
      repaymentAccountId: debit.id,
      autoRepay: true,
      autoRepayEnabledAt: '2026-11-25',
    });

    await core.txService.recordTransaction({
      type: 'expense',
      amount: 60000,
      accountId: credit.id,
      categoryId: 'cat_food',
      date: '2026-11-28',
    });

    await core.txRepo.create({
      type: 'expense',
      amount: 40000,
      accountId: credit.id,
      categoryId: 'cat_food',
      date: '2026-11-29',
      isPlanned: true,
    });

    const res = await core.creditAutoRepayService.runAutoRepayIfNeeded('2026-12-10');
    expect(res.createdCount).toBe(1);
    expect(res.createdTransactions[0].amount).toBe(60000);
  });
});
