import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { NetWorthTrendCard } from '../../src/components/assets/NetWorthTrendCard';
import type { Account } from '../../src/types/account';
import type { Transaction } from '../../src/types/transaction';

const ACCOUNTS: Account[] = [
  {
    id: 'acct_1',
    name: '招行储蓄卡',
    type: 'savings',
    balance: 250000,
    currency: 'CNY',
    icon: 'landmark',
    sortOrder: 1,
    includeInNetWorth: true,
    createdAt: '',
    updatedAt: '',
  },
];

const TRANSACTIONS: Transaction[] = [
  {
    id: 'tx_1',
    type: 'income',
    amount: 50000,
    categoryId: 'cat_salary',
    accountId: 'acct_1',
    date: '2026-11-15',
    createdAt: '',
    updatedAt: '',
  },
];

describe('NetWorthTrendCard', () => {
  it('renders 6-month and 12-month trend points and updates selected month readout on click', () => {
    render(
      <NetWorthTrendCard
        accounts={ACCOUNTS}
        transactions={TRANSACTIONS}
        targetEndMonth="2026-11"
      />
    );

    expect(screen.getByText('净资产趋势')).toBeInTheDocument();
    expect(screen.getByText('2026年11月')).toBeInTheDocument();
    expect(screen.getByText('¥2500.00')).toBeInTheDocument();
    expect(screen.getByText('较上月 +¥500.00')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('networth-point-2026-10'));
    expect(screen.getByText('2026年10月')).toBeInTheDocument();
    expect(screen.getByText('¥2000.00')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '12月' }));
    expect(screen.getByTestId('networth-point-2025-12')).toBeInTheDocument();
  });
});
