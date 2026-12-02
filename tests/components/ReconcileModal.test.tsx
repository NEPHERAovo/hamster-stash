import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ReconcileModal } from '../../src/components/assets/ReconcileModal';
import { useLedgerStore } from '../../src/stores/useLedgerStore';
import type { Account } from '../../src/types/account';

describe('ReconcileModal', () => {
  const reconcileMock = vi.fn().mockResolvedValue(undefined);

  const savingsAccount: Account = {
    id: 'acct-savings',
    name: '招商储蓄卡',
    type: 'savings',
    balance: 100000,
    currency: 'CNY',
    icon: 'landmark',
    sortOrder: 1,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
  };

  const creditAccount: Account = {
    id: 'acct-credit',
    name: '招行信用卡',
    type: 'credit',
    balance: -280000,
    currency: 'CNY',
    icon: 'credit-card',
    sortOrder: 2,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
  };

  beforeEach(() => {
    reconcileMock.mockClear();
    useLedgerStore.setState({
      reconcileAccount: reconcileMock,
    } as Partial<ReturnType<typeof useLedgerStore.getState>>);
  });

  it('calculates reconciliation target via TransactionKeypad arithmetic for savings account', async () => {
    const onClose = vi.fn();

    render(
      <ReconcileModal
        isOpen={true}
        onClose={onClose}
        account={savingsAccount}
      />
    );

    expect(screen.getByText('当前余额')).toBeInTheDocument();
    expect(screen.getByText('¥ 1000.00')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '8' }));
    fireEvent.click(screen.getByRole('button', { name: '0' }));
    fireEvent.click(screen.getByRole('button', { name: '0' }));
    fireEvent.click(screen.getByTitle('加法与乘法运算'));
    fireEvent.click(screen.getByRole('button', { name: '4' }));
    fireEvent.click(screen.getByRole('button', { name: '5' }));
    fireEvent.click(screen.getByRole('button', { name: '0' }));

    expect(screen.getByText('+ ¥ 250.00 (调增)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '确认平账' }));

    await waitFor(() => {
      expect(reconcileMock).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: 'acct-savings',
          targetBalance: 125000,
        })
      );
      expect(onClose).toHaveBeenCalled();
    });
  });

  it('supports debt and surplus modes when reconciling a credit account', async () => {
    const onClose = vi.fn();

    render(
      <ReconcileModal
        isOpen={true}
        onClose={onClose}
        account={creditAccount}
      />
    );

    expect(screen.getByText('当前欠款')).toBeInTheDocument();
    expect(screen.getByText('-¥ 2800.00')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '3' }));
    fireEvent.click(screen.getByRole('button', { name: '0' }));
    fireEvent.click(screen.getByRole('button', { name: '0' }));
    fireEvent.click(screen.getByRole('button', { name: '0' }));

    expect(screen.getByText('- ¥ 200.00 (调减)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '确认平账' }));

    await waitFor(() => {
      expect(reconcileMock).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: 'acct-credit',
          targetBalance: -300000,
        })
      );
    });
  });

  it('switches credit account reconciliation to surplus mode and clears to zero with C', async () => {
    const onClose = vi.fn();

    render(
      <ReconcileModal
        isOpen={true}
        onClose={onClose}
        account={creditAccount}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: '余款' }));
    fireEvent.click(screen.getByRole('button', { name: '5' }));
    fireEvent.click(screen.getByRole('button', { name: '0' }));
    fireEvent.click(screen.getByRole('button', { name: '0' }));

    expect(screen.getByText('+ ¥ 3300.00 (调增)')).toBeInTheDocument();

    fireEvent.click(screen.getByTitle('清空重置'));
    expect(screen.getByText('+ ¥ 2800.00 (调增)')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '确认平账' }));

    await waitFor(() => {
      expect(reconcileMock).toHaveBeenCalledWith(
        expect.objectContaining({
          accountId: 'acct-credit',
          targetBalance: 0,
        })
      );
    });
  });
});
