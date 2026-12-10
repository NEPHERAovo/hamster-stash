import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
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
    const { container } = render(
      <NetWorthTrendCard
        accounts={ACCOUNTS}
        transactions={TRANSACTIONS}
        targetEndMonth="2026-11"
      />
    );

    expect(screen.getByText('净资产趋势')).toBeInTheDocument();
    expect(container.firstElementChild).toHaveAttribute('data-no-tab-swipe', 'true');

    const readout = screen.getByTestId('trend-readout');
    expect(within(readout).getByText('2026年11月')).toBeInTheDocument();
    expect(within(readout).getByText('¥2500.00')).toBeInTheDocument();
    expect(within(readout).getByText('较上月 +¥500.00')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('networth-point-2026-10'));
    expect(within(readout).getByText('2026年10月')).toBeInTheDocument();
    expect(within(readout).getByText('¥2000.00')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '近12月' }));
    expect(screen.getByTestId('networth-point-2025-12')).toBeInTheDocument();
  });

  it('supports 1-month button stepping, 6-month swipe paging, and loan net balance extra info', () => {
    const txsWithLoan: Transaction[] = [
      ...TRANSACTIONS,
      {
        id: 'tx_lend',
        type: 'loan',
        amount: 30000,
        categoryId: 'cat_loan',
        accountId: 'acct_1',
        loanDirection: 'lend',
        loanRole: 'origin',
        loanStatus: 'pending',
        date: '2026-11-10',
        createdAt: '',
        updatedAt: '',
      },
    ];

    const { container } = render(
      <NetWorthTrendCard
        accounts={ACCOUNTS}
        transactions={txsWithLoan}
        targetEndMonth="2026-11"
      />
    );

    expect(screen.getByText('账户 ¥2500.00')).toBeInTheDocument();
    expect(screen.getByText('借贷净额 +¥300.00')).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('上个月'));
    const readout = screen.getByTestId('trend-readout');
    expect(within(readout).getByText('2026年10月')).toBeInTheDocument();

    const chartArea = container.querySelector('.touch-pan-y')!;
    fireEvent.touchStart(chartArea, { touches: [{ clientX: 40, clientY: 40 }] });
    fireEvent.touchEnd(chartArea, { changedTouches: [{ clientX: 160, clientY: 40 }] });
    expect(within(readout).getByText('2026年4月')).toBeInTheDocument();

    fireEvent.touchStart(chartArea, { touches: [{ clientX: 160, clientY: 40 }] });
    fireEvent.touchEnd(chartArea, { changedTouches: [{ clientX: 40, clientY: 40 }] });
    expect(within(readout).getByText('2026年10月')).toBeInTheDocument();
  });
});
