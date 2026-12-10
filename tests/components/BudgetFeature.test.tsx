import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { BalanceSummaryCard } from '../../src/components/ledger/BalanceSummaryCard';
import { StatsView } from '../../src/components/stats/StatsView';
import { SettingsCard } from '../../src/components/settings/SettingsCard';
import { BudgetConfigModal } from '../../src/components/stats/BudgetConfigModal';
import { resolveMonthlyBudget, usePreferenceStore } from '../../src/stores/usePreferenceStore';
import type { Category } from '../../src/types/category';
import type { Account } from '../../src/types/account';
import type { Transaction } from '../../src/types/transaction';
import { currentYearMonth, stepYearMonth } from '../../src/utils/date';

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

describe('Optional monthly budget feature', () => {
  beforeEach(() => {
    localStorage.clear();
    usePreferenceStore.setState({
      isBudgetEnabled: false,
      monthlyBudgetCents: null,
      monthlyBudgetOverrides: {},
    });
  });

  it('opens budget setup modal from SettingsCard when enabling budget without a default and displays saved amount', () => {
    render(<SettingsCard />);
    const budgetSwitch = screen.getByRole('switch', { name: '预算管理' });
    expect(budgetSwitch).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByText('月度默认预算')).toBeNull();

    fireEvent.click(budgetSwitch);
    expect(usePreferenceStore.getState().isBudgetEnabled).toBe(true);
    expect(budgetSwitch).toHaveAttribute('aria-checked', 'true');
    expect(screen.getAllByText('月度默认预算').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('未设置')).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: '月度预算' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '每月通用' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '¥2000' }));
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    expect(usePreferenceStore.getState().monthlyBudgetCents).toBe(200000);
    expect(screen.getByText('¥2000.00')).toBeInTheDocument();
  });

  it('shows clean non-button layout on BalanceSummaryCard with separate edit controls', () => {
    const onEditBudget = vi.fn();
    const { rerender } = render(
      <BalanceSummaryCard
        summary={{ totalIncome: 500000, totalExpense: 120000, netBalance: 380000, retentionRate: 76 }}
        isBudgetEnabled={false}
        monthlyBudgetCents={null}
      />
    );
    expect(screen.queryByText(/月预算/)).toBeNull();

    rerender(
      <BalanceSummaryCard
        summary={{ totalIncome: 500000, totalExpense: 120000, netBalance: 380000, retentionRate: 76 }}
        isBudgetEnabled={true}
        monthlyBudgetCents={null}
        onEditBudget={onEditBudget}
      />
    );
    expect(screen.getByText('月预算 · 未设置')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    expect(onEditBudget).toHaveBeenCalledTimes(1);

    rerender(
      <BalanceSummaryCard
        summary={{ totalIncome: 500000, totalExpense: 120000, netBalance: 380000, retentionRate: 76 }}
        isBudgetEnabled={true}
        monthlyBudgetCents={200000}
        onEditBudget={onEditBudget}
      />
    );
    const budgetLabel = screen.getByText('月预算 ¥2000.00');
    const remainingLabel = screen.getByText('剩余 ¥800.00');
    expect(budgetLabel.closest('button')).toBeNull();
    expect(remainingLabel.closest('button')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '调整预算' }));
    expect(onEditBudget).toHaveBeenCalledTimes(2);
  });

  it('renders read-only budget bar in StatsView without any settings trigger', () => {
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

    usePreferenceStore.setState({
      isBudgetEnabled: true,
      monthlyBudgetCents: 200000,
      monthlyBudgetOverrides: {},
    });

    const { rerender } = render(
      <StatsView allTransactions={txs} categories={CATEGORIES} accounts={ACCOUNTS} />
    );

    expect(screen.queryByRole('button', { name: '预算' })).toBeNull();
    expect(screen.getByText('月预算 ¥2000.00 · 已用 75%')).toBeInTheDocument();
    expect(screen.getByText('剩余 ¥500.00')).toBeInTheDocument();
    expect(screen.getByText('剩余 ¥500.00').closest('button')).toBeNull();

    usePreferenceStore.setState({
      monthlyBudgetOverrides: { [ym]: 300000 },
    });
    rerender(<StatsView allTransactions={txs} categories={CATEGORIES} accounts={ACCOUNTS} />);
    expect(screen.getByText('月预算 ¥3000.00 · 已用 50%')).toBeInTheDocument();
    expect(screen.getByText('剩余 ¥1500.00')).toBeInTheDocument();
  });

  it('shows live expense preview, preset chips, and per-month override in BudgetConfigModal', () => {
    const ym = currentYearMonth();
    const prevYm = stepYearMonth(ym, -1);
    const [y, m] = ym.split('-');
    const monthLabel = `${y}年${Number(m)}月`;

    const onClose = vi.fn();
    const { rerender } = render(
      <BudgetConfigModal
        isOpen={true}
        onClose={onClose}
        targetMonth={ym}
        monthlyBudgetCents={null}
        monthlyBudgetOverrides={{}}
        currentExpenseCents={150000}
        onSave={(cfg) => usePreferenceStore.getState().saveBudgetConfig(cfg)}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: '¥2000' }));
    expect(screen.getByText('已支出 ¥1500.00')).toBeInTheDocument();
    expect(screen.getByText('预计剩余 ¥500.00')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '¥1000' }));
    expect(screen.getByText('预计超支 ¥500.00')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '¥2000' }));
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(usePreferenceStore.getState().monthlyBudgetCents).toBe(200000);

    rerender(
      <BudgetConfigModal
        isOpen={true}
        onClose={onClose}
        targetMonth={ym}
        monthlyBudgetCents={usePreferenceStore.getState().monthlyBudgetCents}
        monthlyBudgetOverrides={usePreferenceStore.getState().monthlyBudgetOverrides}
        currentExpenseCents={150000}
        onSave={(cfg) => usePreferenceStore.getState().saveBudgetConfig(cfg)}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: `仅 ${monthLabel}` }));
    fireEvent.click(screen.getByRole('button', { name: '¥3000' }));
    fireEvent.click(screen.getByRole('button', { name: '保存' }));

    const stateAfterOverride = usePreferenceStore.getState();
    expect(stateAfterOverride.monthlyBudgetCents).toBe(200000);
    expect(stateAfterOverride.monthlyBudgetOverrides).toEqual({ [ym]: 300000 });
    expect(resolveMonthlyBudget(stateAfterOverride.monthlyBudgetCents, stateAfterOverride.monthlyBudgetOverrides, ym)).toBe(300000);
    expect(resolveMonthlyBudget(stateAfterOverride.monthlyBudgetCents, stateAfterOverride.monthlyBudgetOverrides, prevYm)).toBe(200000);

    rerender(
      <BudgetConfigModal
        isOpen={true}
        onClose={onClose}
        targetMonth={ym}
        monthlyBudgetCents={stateAfterOverride.monthlyBudgetCents}
        monthlyBudgetOverrides={stateAfterOverride.monthlyBudgetOverrides}
        currentExpenseCents={150000}
        onSave={(cfg) => usePreferenceStore.getState().saveBudgetConfig(cfg)}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: '恢复默认' }));
    expect(usePreferenceStore.getState().monthlyBudgetOverrides).toEqual({});
  });

  it('supports keypad arithmetic and clearing budget via TransactionKeypad in BudgetConfigModal', () => {
    const ym = currentYearMonth();
    const onClose = vi.fn();

    const { rerender } = render(
      <BudgetConfigModal
        isOpen={true}
        onClose={onClose}
        targetMonth={ym}
        monthlyBudgetCents={null}
        monthlyBudgetOverrides={{}}
        currentExpenseCents={100000}
        onSave={(cfg) => usePreferenceStore.getState().saveBudgetConfig(cfg)}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: '2' }));
    fireEvent.click(screen.getByRole('button', { name: '5' }));
    fireEvent.click(screen.getByRole('button', { name: '0' }));
    fireEvent.click(screen.getByRole('button', { name: '0' }));
    fireEvent.click(screen.getByTitle('加法与乘法运算'));
    fireEvent.click(screen.getByRole('button', { name: '5' }));
    fireEvent.click(screen.getByRole('button', { name: '0' }));
    fireEvent.click(screen.getByRole('button', { name: '0' }));

    expect(screen.getByText('预计剩余 ¥2000.00')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(usePreferenceStore.getState().monthlyBudgetCents).toBe(300000);

    rerender(
      <BudgetConfigModal
        isOpen={true}
        onClose={onClose}
        targetMonth={ym}
        monthlyBudgetCents={300000}
        monthlyBudgetOverrides={{}}
        currentExpenseCents={100000}
        onSave={(cfg) => usePreferenceStore.getState().saveBudgetConfig(cfg)}
      />
    );

    fireEvent.click(screen.getByTitle('清空重置'));
    fireEvent.click(screen.getByRole('button', { name: '清除预算' }));
    expect(usePreferenceStore.getState().monthlyBudgetCents).toBeNull();
  });
});
