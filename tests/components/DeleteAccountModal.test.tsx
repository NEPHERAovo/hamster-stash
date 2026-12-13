import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { DeleteAccountModal } from '../../src/components/assets/DeleteAccountModal';
import type { Account } from '../../src/types/account';
import type { Transaction } from '../../src/types/transaction';

const mockAccounts: Account[] = [
  {
    id: 'acct_del',
    name: '待删储蓄卡',
    type: 'savings',
    balance: 100000,
    currency: 'CNY',
    sortOrder: 1,
    icon: 'wallet',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
  },
  {
    id: 'acct_target_pos',
    name: '招商银行',
    type: 'savings',
    balance: 250000,
    currency: 'CNY',
    sortOrder: 2,
    icon: 'landmark',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
  },
  {
    id: 'acct_target_neg',
    name: '信用卡',
    type: 'credit',
    balance: -80000,
    currency: 'CNY',
    sortOrder: 3,
    icon: 'credit-card',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
  },
];

const mockTransactions: Transaction[] = [
  {
    id: 'tx_1',
    type: 'expense',
    amount: 5000,
    accountId: 'acct_del',
    categoryId: 'cat_food',
    date: '2026-10-05',
    createdAt: '2026-10-05T00:00:00.000Z',
    updatedAt: '2026-10-05T00:00:00.000Z',
  },
  {
    id: 'tx_2',
    type: 'transfer',
    amount: 20000,
    accountId: 'acct_del',
    toAccountId: 'acct_target_pos',
    categoryId: 'cat_transfer',
    date: '2026-10-06',
    createdAt: '2026-10-06T00:00:00.000Z',
    updatedAt: '2026-10-06T00:00:00.000Z',
  },
];

describe('DeleteAccountModal', () => {
  it('defaults to migrating transactions, shows internal transfer notice, and submits migrateToAccountId', async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <DeleteAccountModal
        isOpen={true}
        account={mockAccounts[0]}
        accounts={mockAccounts}
        transactions={mockTransactions}
        onClose={onClose}
        onConfirm={onConfirm}
      />
    );

    expect(screen.getByText('待删储蓄卡')).toBeInTheDocument();
    expect(screen.getByText('2 笔账单')).toBeInTheDocument();
    expect(screen.getByText('含 1 笔与目标账户的互转记录将自动移除')).toBeInTheDocument();

    const posBal = screen.getByText('¥2500.00');
    const negBal = screen.getByText('-¥800.00');
    expect(posBal.className).toContain('text-(--color-income)');
    expect(negBal.className).toContain('text-(--color-expense)');

    fireEvent.click(screen.getByRole('button', { name: /信用卡/ }));
    expect(screen.queryByText(/互转记录将自动移除/)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '转移并删除' }));

    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledWith({ migrateToAccountId: 'acct_target_neg' });
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });

  it('supports switching to force delete without migrating transactions', async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();

    render(
      <DeleteAccountModal
        isOpen={true}
        account={mockAccounts[0]}
        accounts={mockAccounts}
        transactions={mockTransactions}
        onClose={onClose}
        onConfirm={onConfirm}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: '不转移，一并删除' }));
    expect(screen.getByText('删除后将一并清除该账户下的 2 笔账单')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '确认删除' }));

    await waitFor(() => {
      expect(onConfirm).toHaveBeenCalledWith({ force: true });
      expect(onClose).toHaveBeenCalledTimes(1);
    });
  });
});
