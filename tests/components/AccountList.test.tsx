import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AccountList } from '../../src/components/assets/AccountList';
import { NetWorthHeader } from '../../src/components/assets/NetWorthHeader';
import type { Account } from '../../src/types/account';
import type { PendingSettlementSummary } from '../../src/domain/transaction/transactionService';

const mockAccounts: Account[] = [
  {
    id: 'acct-1',
    name: '微信钱包',
    type: 'savings',
    balance: 50000,
    currency: 'CNY',
    sortOrder: 1,
    icon: 'wallet',
    includeInNetWorth: true,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
  },
  {
    id: 'acct-2',
    name: '招商银行',
    note: '日常工资卡',
    type: 'savings',
    balance: 200000,
    currency: 'CNY',
    sortOrder: 2,
    icon: 'landmark',
    includeInNetWorth: true,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
  },
  {
    id: 'acct-3',
    name: '招行信用卡',
    type: 'credit',
    balance: -150000,
    currency: 'CNY',
    sortOrder: 3,
    icon: 'credit-card',
    includeInNetWorth: true,
    creditLimit: 2000000,
    repaymentDay: 23,
    repaymentAccountId: 'acct-2',
    autoRepay: true,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
  },
];

describe('AccountList Component', () => {
  it('renders savings and credit accounts with repayment day and available credit', () => {
    const handleSelect = vi.fn();
    render(<AccountList accounts={mockAccounts} onSelectAccount={handleSelect} />);

    expect(screen.getByText('储蓄账户')).toBeInTheDocument();
    expect(screen.getByText('信用账户')).toBeInTheDocument();
    expect(screen.getByText('微信钱包')).toBeInTheDocument();
    expect(screen.getByText('招商银行')).toBeInTheDocument();
    expect(screen.getByText('日常工资卡')).toBeInTheDocument();
    expect(screen.getByText('招行信用卡')).toBeInTheDocument();
    expect(screen.getByText('23日还款')).toBeInTheDocument();
    expect(screen.getByText('可用额度 ¥18500.00')).toBeInTheDocument();
    expect(screen.getByText('-¥ 1500.00')).toBeInTheDocument();
    expect(screen.queryByText(/合计/)).toBeNull();
    expect(screen.queryByText('共 2 项')).toBeNull();
    expect(screen.getByText('欠款 ¥1500.00')).toBeInTheDocument();
  });

  it('triggers onSelectAccount when account row is clicked in multi-account state', () => {
    const handleSelect = vi.fn();
    render(<AccountList accounts={mockAccounts} onSelectAccount={handleSelect} />);

    const accountRow = screen.getByText('微信钱包');
    fireEvent.click(accountRow);

    expect(handleSelect).toHaveBeenCalledTimes(1);
    expect(handleSelect).toHaveBeenCalledWith(mockAccounts[0]);
  });
});

describe('NetWorthHeader Component', () => {
  const emptySummary: PendingSettlementSummary = {
    pendingLoans: [],
    pendingReimbursements: [],
    pendingInstallments: [],
    lendPendingAmount: 0,
    borrowPendingAmount: 0,
    reimbPendingAmount: 0,
    installmentPendingAmount: 0,
    netPendingAmount: 0,
    excludedTransactionIds: [],
  };

  it('hides the settlement entry when there are no pending settlements', () => {
    render(<NetWorthHeader netWorthCents={5949200} summary={emptySummary} />);
    expect(screen.getByText('¥ 59492.00')).toBeInTheDocument();
    expect(screen.queryByText('待结算')).toBeNull();
    expect(screen.queryByText('无待办')).toBeNull();
  });

  it('renders clean settlement summary without middot clutter when pending items exist', () => {
    const onClickLoanHub = vi.fn();
    render(
      <NetWorthHeader
        netWorthCents={5949200}
        summary={{
          ...emptySummary,
          pendingLoans: [
            {
              id: 'tx_loan_1',
              type: 'loan',
              loanDirection: 'lend',
              amount: 50000,
              accountId: 'acct-1',
              categoryId: 'cat_loan',
              date: '2026-11-01',
              createdAt: '2026-11-01T00:00:00.000Z',
              updatedAt: '2026-11-01T00:00:00.000Z',
            },
          ],
          lendPendingAmount: 50000,
          borrowPendingAmount: 1240000,
          netPendingAmount: -1190000,
        }}
        onClickLoanHub={onClickLoanHub}
      />
    );

    expect(screen.getByText('待结算')).toBeInTheDocument();
    expect(screen.getByText('待收 ¥500.00')).toBeInTheDocument();
    expect(screen.getByText('待还 ¥12400.00')).toBeInTheDocument();
    expect(screen.getByText('-¥11900.00')).toBeInTheDocument();
    expect(screen.queryByText(/净待结/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /待结算/ }));
    expect(onClickLoanHub).toHaveBeenCalledTimes(1);
  });
});
