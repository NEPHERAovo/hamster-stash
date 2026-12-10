import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { BalanceSummaryCard } from '../../src/components/ledger/BalanceSummaryCard';
import type { MonthSummary } from '../../domain/finance/balanceCalculator';
import { currentYearMonth } from '../../src/utils/date';

describe('BalanceSummaryCard component', () => {
  it('renders positive net balance with SURPLUS stamp and clean label', () => {
    const surplusSummary: MonthSummary = {
      totalIncome: 1250000, // ¥12,500.00
      totalExpense: 32550,   // ¥325.50
      netBalance: 1217450,   // ¥12,174.50
      savingsRate: 0.97,
      dailyExpenseAvg: 1085,
    };

    const { rerender } = render(
      <BalanceSummaryCard summary={surplusSummary} monthStr={currentYearMonth()} />
    );

    expect(screen.queryByText(/November Ledger/i)).toBeNull();

    expect(screen.getByText('本月支出')).toBeInTheDocument();

    const stamp = screen.getByText('盈余');
    expect(stamp).toBeInTheDocument();
    expect(stamp.className).toContain('stamp-income');

    const expenses = screen.getAllByText(/325\.50/);
    expect(expenses.length).toBe(2);

    expect(screen.getByText('+12500.00')).toBeInTheDocument();
    expect(screen.getByText('+12174.50')).toBeInTheDocument();

    const otherMonth = currentYearMonth().endsWith('-08') ? '2026-07' : '2026-08';
    const expectedLabel = otherMonth.endsWith('-07') ? '7月支出' : '8月支出';
    rerender(<BalanceSummaryCard summary={surplusSummary} monthStr={otherMonth} />);
    expect(screen.getByText(expectedLabel)).toBeInTheDocument();
  });

  it('renders deficit balance with 净流出 stamp when netBalance is negative', () => {
    const deficitSummary: MonthSummary = {
      totalIncome: 100000,
      totalExpense: 300000,
      netBalance: -200000,
      savingsRate: 0,
      dailyExpenseAvg: 10000,
    };

    render(<BalanceSummaryCard summary={deficitSummary} monthStr="2026-11" />);

    const stamp = screen.getByText('净流出');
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

  it('hides cashflow cushion when no planned transactions exist and reveals 4-quadrant summaries when planned items are present', () => {
    const onJumpToMonth = vi.fn();
    const baseSummary: MonthSummary = {
      totalIncome: 500000,
      totalExpense: 100000,
      netBalance: 400000,
      retentionRate: 80,
      plannedExpense: 0,
    };

    const { rerender } = render(
      <BalanceSummaryCard
        summary={baseSummary}
        isBudgetEnabled={false}
        cashflowOverview={{
          hasPlannedTransactions: false,
          thisMonthPlannedExpense: 0,
          thisMonthPlannedIncome: 0,
          nextMonthKey: '2027-01',
          nextMonthPlannedExpense: 0,
          nextMonthPlannedIncome: 0,
          rolling30dPlannedExpense: 0,
          liquidSavingsBalance: 1000000,
          creditDebt: 150000,
          safeToSpendCents: 850000,
        }}
      />
    );

    expect(screen.queryByText(/安全垫/)).toBeNull();
    expect(screen.queryByText(/待入账/)).toBeNull();

    rerender(
      <BalanceSummaryCard
        summary={{ ...baseSummary, plannedExpense: 12000 }}
        isBudgetEnabled={false}
        cashflowOverview={{
          hasPlannedTransactions: true,
          thisMonthPlannedExpense: 12000,
          thisMonthPlannedIncome: 0,
          nextMonthKey: '2027-01',
          nextMonthPlannedExpense: 320000,
          nextMonthPlannedIncome: 0,
          rolling30dPlannedExpense: 332000,
          liquidSavingsBalance: 1000000,
          creditDebt: 150000,
          safeToSpendCents: 518000,
        }}
        onJumpToMonth={onJumpToMonth}
      />
    );

    expect(screen.getByText('本月待入账')).toBeInTheDocument();
    expect(screen.getByText('¥120.00')).toBeInTheDocument();
    expect(screen.getByText('下月待入账')).toBeInTheDocument();
    expect(screen.queryByText(/安全垫/)).toBeNull();
    expect(screen.queryByText(/下月计划/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /¥3200\.00/ }));
    expect(onJumpToMonth).toHaveBeenCalledWith('2027-01');

    rerender(
      <BalanceSummaryCard
        summary={{ ...baseSummary, plannedExpense: 12000 }}
        isBudgetEnabled={true}
        monthlyBudgetCents={200000}
        cashflowOverview={{
          hasPlannedTransactions: true,
          thisMonthPlannedExpense: 12000,
          thisMonthPlannedIncome: 0,
          nextMonthKey: '2027-01',
          nextMonthPlannedExpense: 320000,
          nextMonthPlannedIncome: 0,
          rolling30dPlannedExpense: 332000,
          liquidSavingsBalance: 1000000,
          creditDebt: 150000,
          safeToSpendCents: 518000,
        }}
      />
    );

    expect(screen.getByText('月预算 ¥2000.00')).toBeInTheDocument();
    expect(screen.getByText('含待入账 ¥120.00')).toBeInTheDocument();
    expect(screen.getByText('剩余 ¥880.00')).toBeInTheDocument();
  });
});
