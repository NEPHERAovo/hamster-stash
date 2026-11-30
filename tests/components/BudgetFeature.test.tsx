import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { BalanceSummaryCard } from '../../src/components/ledger/BalanceSummaryCard';
import { StatsView } from '../../src/components/stats/StatsView';
import { SettingsCard } from '../../src/components/settings/SettingsCard';
import { usePreferenceStore } from '../../src/stores/usePreferenceStore';
import type { Category } from '../../src/types/category';
import type { Account } from '../../src/types/account';
import type { Transaction } from '../../src/types/transaction';
import { currentYearMonth } from '../../src/utils/date';

const CATEGORIES: Category[] = [
  {
    id: 'cat_food',
    name: '餐饮',
    type: 'expense',
    icon: 'utensils',
    color: 'var(--cat-food)',
    sortOrder: 1,
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'cat_shop',
    name: '购物',
    type: 'expense',
    icon: 'shopping-bag',
    color: 'var(--cat-shopping)',
    sortOrder: 2,
    createdAt: '',
    updatedAt: '',
  },
];

const ACCOUNTS: Account[] = [
  {
    id: 'acct_1',
    name: '现金',
    type: 'savings',
    balance: 100000,
    currency: 'CNY',
    icon: 'wallet',
    sortOrder: 1,
    createdAt: '',
    updatedAt: '',
  },
];

describe('Optional budget management feature', () => {
  beforeEach(() => {
    localStorage.clear();
    usePreferenceStore.setState({
      isBudgetEnabled: false,
      monthlyBudgetCents: null,
      categoryBudgetsCents: {},
    });
  });

  it('toggles budget feature from SettingsCard switch', () => {
    render(<SettingsCard />);
    const budgetSwitch = screen.getByRole('switch', { name: '预算管理' });
    expect(budgetSwitch).toHaveAttribute('aria-checked', 'false');

    fireEvent.click(budgetSwitch);
    expect(usePreferenceStore.getState().isBudgetEnabled).toBe(true);
    expect(budgetSwitch).toHaveAttribute('aria-checked', 'true');
  });

  it('shows remaining and overspent budget progress on BalanceSummaryCard only when configured', () => {
    const { rerender } = render(
      <BalanceSummaryCard
        summary={{ totalIncome: 500000, totalExpense: 120000, netBalance: 380000, retentionRate: 76 }}
        monthlyBudgetCents={null}
      />
    );
    expect(screen.queryByText(/月预算/)).toBeNull();

    rerender(
      <BalanceSummaryCard
        summary={{ totalIncome: 500000, totalExpense: 120000, netBalance: 380000, retentionRate: 76 }}
        monthlyBudgetCents={200000}
      />
    );
    expect(screen.getByText('月预算 ¥2000.00')).toBeInTheDocument();
    expect(screen.getByText('剩余 ¥800.00')).toBeInTheDocument();

    rerender(
      <BalanceSummaryCard
        summary={{ totalIncome: 500000, totalExpense: 250000, netBalance: 250000, retentionRate: 50 }}
        monthlyBudgetCents={200000}
      />
    );
    expect(screen.getByText('超支 ¥500.00')).toBeInTheDocument();
  });

  it('hides budget controls in StatsView when disabled and configures monthly & category budgets when enabled', () => {
    const ym = currentYearMonth();
    const txs: Transaction[] = [
      {
        id: 'tx_food_1',
        type: 'expense',
        amount: 60000,
        categoryId: 'cat_food',
        accountId: 'acct_1',
        date: `${ym}-10`,
        note: '聚餐',
        createdAt: `${ym}-10T10:00:00.000Z`,
        updatedAt: `${ym}-10T10:00:00.000Z`,
      },
      {
        id: 'tx_shop_1',
        type: 'expense',
        amount: 90000,
        categoryId: 'cat_shop',
        accountId: 'acct_1',
        date: `${ym}-11`,
        note: '外套',
        createdAt: `${ym}-11T10:00:00.000Z`,
        updatedAt: `${ym}-11T10:00:00.000Z`,
      },
    ];

    const { rerender } = render(
      <StatsView allTransactions={txs} categories={CATEGORIES} accounts={ACCOUNTS} />
    );
    expect(screen.queryByRole('button', { name: '预算' })).toBeNull();

    usePreferenceStore.setState({ isBudgetEnabled: true });
    rerender(<StatsView allTransactions={txs} categories={CATEGORIES} accounts={ACCOUNTS} />);

    const budgetBtn = screen.getByRole('button', { name: '预算' });
    fireEvent.click(budgetBtn);

    const inputs = screen.getAllByPlaceholderText('不限');
    fireEvent.change(inputs[0], { target: { value: '2000' } });
    fireEvent.change(inputs[1], { target: { value: '500' } });
    fireEvent.change(inputs[2], { target: { value: '1200' } });

    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(usePreferenceStore.getState().monthlyBudgetCents).toBe(200000);
    expect(usePreferenceStore.getState().categoryBudgetsCents).toEqual({
      cat_food: 50000,
      cat_shop: 120000,
    });
    expect(screen.getByText('月预算 ¥2000.00 · 已用 75%')).toBeInTheDocument();
    expect(screen.getByText('剩余 ¥500.00')).toBeInTheDocument();
    expect(screen.getByText(/超支 ¥100\.00/)).toBeInTheDocument();
    expect(screen.getByText(/余 ¥300\.00/)).toBeInTheDocument();
  });
});
