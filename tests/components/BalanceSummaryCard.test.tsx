import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { BalanceSummaryCard } from '../../src/components/ledger/BalanceSummaryCard';
import type { MonthSummary } from '../../domain/finance/balanceCalculator';

describe('BalanceSummaryCard component', () => {
  it('renders positive net balance with SURPLUS stamp and clean label', () => {
    const surplusSummary: MonthSummary = {
      totalIncome: 1250000, // ¥12,500.00
      totalExpense: 32550,   // ¥325.50
      netBalance: 1217450,   // ¥12,174.50
      savingsRate: 0.97,
      dailyExpenseAvg: 1085,
    };

    render(<BalanceSummaryCard summary={surplusSummary} monthStr="2026-11" />);

    expect(screen.queryByText(/November Ledger/i)).toBeNull();

    expect(screen.getByText('本月支出')).toBeInTheDocument();

    const stamp = screen.getByText('盈余');
    expect(stamp).toBeInTheDocument();
    expect(stamp.className).toContain('stamp-income');

    const expenses = screen.getAllByText(/325\.50/);
    expect(expenses.length).toBe(2);

    expect(screen.getByText('+12500.00')).toBeInTheDocument();
    expect(screen.getByText('+12174.50')).toBeInTheDocument();
  });

  it('renders deficit balance with 超支 stamp when netBalance is negative', () => {
    const deficitSummary: MonthSummary = {
      totalIncome: 100000,
      totalExpense: 300000,
      netBalance: -200000,
      savingsRate: 0,
      dailyExpenseAvg: 10000,
    };

    render(<BalanceSummaryCard summary={deficitSummary} monthStr="2026-11" />);

    const stamp = screen.getByText('超支');
    expect(stamp).toBeInTheDocument();
    expect(stamp.className).not.toContain('stamp-income');

    const expenses = screen.getAllByText(/3000\.00/);
    expect(expenses.length).toBe(2);
    expect(screen.getByText('-2000.00')).toBeInTheDocument();
  });

  it('triggers onEditBudget when clicking the budget setup prompt or budget bar', () => {
    const onEditBudget = vi.fn();
    const summary: MonthSummary = {
      totalIncome: 500000,
      totalExpense: 100000,
      netBalance: 400000,
      retentionRate: 80,
    };

    const { rerender } = render(
      <BalanceSummaryCard
        summary={summary}
        isBudgetEnabled={true}
        monthlyBudgetCents={null}
        onEditBudget={onEditBudget}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: '设置' }));
    expect(onEditBudget).toHaveBeenCalledTimes(1);

    rerender(
      <BalanceSummaryCard
        summary={summary}
        isBudgetEnabled={true}
        monthlyBudgetCents={200000}
        onEditBudget={onEditBudget}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: '调整预算' }));
    expect(onEditBudget).toHaveBeenCalledTimes(2);
  });
});
