import { describe, it, expect } from 'vitest';
import { computeMonthSummary } from '../../src/domain/finance/balanceCalculator';
import { computeFutureCashflowOverview } from '../../src/domain/finance/plannedTransaction';
import type { Account } from '../../src/types/account';
import type { Transaction } from '../../src/types/transaction';

describe('Future Cashflow & MonthSummary Planned Separation', () => {
  const accounts: Account[] = [
    {
      id: 'acct_bank',
      name: '招商银行',
      type: 'savings',
      balance: 1000000, // 10,000.00
      currency: 'CNY',
      icon: 'landmark',
      sortOrder: 1,
      includeInNetWorth: true,
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'acct_credit',
      name: '招商信用卡',
      type: 'credit',
      balance: -150000, // -1,500.00 debt
      creditLimit: 2000000,
      currency: 'CNY',
      icon: 'credit-card',
      sortOrder: 2,
      includeInNetWorth: true,
      createdAt: '',
      updatedAt: '',
    },
    {
      id: 'acct_excluded',
      name: '托管账户',
      type: 'savings',
      balance: 500000,
      currency: 'CNY',
      icon: 'wallet',
      sortOrder: 3,
      includeInNetWorth: false,
      createdAt: '',
      updatedAt: '',
    },
  ];

  it('reports hasPlannedTransactions = false when no planned transactions exist', () => {
    const txs: Transaction[] = [
      {
        id: 'tx_posted_1',
        type: 'expense',
        amount: 2500,
        accountId: 'acct_bank',
        categoryId: 'cat_food',
        date: '2026-12-02',
        createdAt: '',
        updatedAt: '',
      },
    ];

    const overview = computeFutureCashflowOverview({
      accounts,
      transactions: txs,
      currentMonth: '2026-12',
      asOfDate: '2026-12-03',
    });

    expect(overview.hasPlannedTransactions).toBe(false);
    expect(overview.thisMonthPlannedExpense).toBe(0);
    expect(overview.nextMonthPlannedExpense).toBe(0);
    expect(overview.rolling30dPlannedExpense).toBe(0);
    expect(overview.liquidSavingsBalance).toBe(1000000);
    expect(overview.creditDebt).toBe(150000);
    expect(overview.safeToSpendCents).toBe(850000);
  });

  it('computes month summary, next-month preview, and 30-day safe-to-spend without double-counting credit repayments', () => {
    const txs: Transaction[] = [
      {
        id: 'tx_posted_exp',
        type: 'expense',
        amount: 50000, // 500.00 posted this month
        accountId: 'acct_bank',
        categoryId: 'cat_food',
        date: '2026-12-01',
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'tx_planned_this_month',
        type: 'expense',
        amount: 12000, // 120.00 planned later this month
        accountId: 'acct_bank',
        categoryId: 'cat_comm',
        date: '2026-12-12',
        isPlanned: true,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'tx_planned_next_month_rent',
        type: 'expense',
        amount: 320000, // 3,200.00 planned Jan 2 (within 30d of Dec 3)
        accountId: 'acct_bank',
        categoryId: 'cat_home',
        date: '2027-01-02',
        isPlanned: true,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'tx_planned_next_month_late',
        type: 'expense',
        amount: 80000, // 800.00 planned Jan 15 (outside 30d window of Dec 3)
        accountId: 'acct_bank',
        categoryId: 'cat_health',
        date: '2027-01-15',
        isPlanned: true,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'tx_planned_credit_repay',
        type: 'transfer',
        amount: 150000,
        accountId: 'acct_bank',
        toAccountId: 'acct_credit',
        categoryId: 'cat_transfer',
        date: '2026-12-23',
        isPlanned: true,
        createdAt: '',
        updatedAt: '',
      },
      {
        id: 'tx_planned_excluded_acct',
        type: 'expense',
        amount: 99900,
        accountId: 'acct_excluded',
        categoryId: 'cat_other',
        date: '2026-12-20',
        isPlanned: true,
        createdAt: '',
        updatedAt: '',
      },
    ];

    const summary = computeMonthSummary(
      txs.filter((t) => t.date.startsWith('2026-12')),
      txs,
      { currentMonth: '2026-12', includedAccountIds: new Set(['acct_bank', 'acct_credit']) }
    );
    expect(summary.totalExpense).toBe(50000);
    expect(summary.plannedExpense).toBe(12000);
    expect(summary.netBalance).toBe(-50000);

    const overview = computeFutureCashflowOverview({
      accounts,
      transactions: txs,
      currentMonth: '2026-12',
      asOfDate: '2026-12-03',
    });

    expect(overview.hasPlannedTransactions).toBe(true);
    expect(overview.thisMonthPlannedExpense).toBe(12000);
    expect(overview.nextMonthKey).toBe('2027-01');
    expect(overview.nextMonthPlannedExpense).toBe(400000);
    expect(overview.rolling30dPlannedExpense).toBe(332000);
    expect(overview.safeToSpendCents).toBe(1000000 - 150000 - 332000);
  });
});
