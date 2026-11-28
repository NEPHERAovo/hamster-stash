import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CreateAccountModal } from '../../src/components/assets/CreateAccountModal';
import { AccountDetailSubPage } from '../../src/components/assets/AccountDetailSubPage';
import type { Account } from '../../src/types/account';

describe('Credit Account Features', () => {
  const mockDebitAccount: Account = {
    id: 'acct-debit',
    name: '招商银行储蓄卡',
    type: 'savings',
    balance: 500000,
    currency: 'CNY',
    icon: 'landmark',
    sortOrder: 1,
    includeInNetWorth: true,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
  };

  const mockCreditAccount: Account = {
    id: 'acct-credit',
    name: '招行经典白金卡',
    note: '海淘专用',
    type: 'credit',
    balance: -280000,
    currency: 'CNY',
    icon: 'credit-card',
    sortOrder: 2,
    includeInNetWorth: true,
    creditLimit: 5000000,
    repaymentDay: 25,
    repaymentAccountId: 'acct-debit',
    autoRepay: true,
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
  };

  it('renders credit account options and submits repayment config in CreateAccountModal', async () => {
    const handleSubmit = vi.fn();
    const handleClose = vi.fn();

    render(
      <CreateAccountModal
        isOpen={true}
        onClose={handleClose}
        accounts={[mockDebitAccount]}
        onSubmit={handleSubmit}
      />
    );

    fireEvent.click(screen.getByText('信用账户'));

    expect(screen.getByText('账户类型')).toBeInTheDocument();
    expect(screen.getByText('每月还款日')).toBeInTheDocument();
    expect(screen.getByText('自动还款')).toBeInTheDocument();

    const nameInput = screen.getByPlaceholderText('输入信用账户名称');
    fireEvent.change(nameInput, { target: { value: '广发信用卡' } });

    const noteInput = screen.getByPlaceholderText('添加备注');
    fireEvent.change(noteInput, { target: { value: '出差专用卡' } });

    const repaymentDayBtn = screen.getByText('每月还款日').closest('div')!.querySelector('button')!;
    fireEvent.click(repaymentDayBtn);
    fireEvent.click(screen.getByRole('button', { name: '18' }));

    fireEvent.click(screen.getByRole('button', { name: mockDebitAccount.name }));

    const autoRepaySwitch = screen.getByRole('switch', { name: '自动还款' });
    fireEvent.click(autoRepaySwitch);

    const submitBtn = screen.getByText('确认创建');
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(handleSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          name: '广发信用卡',
          note: '出差专用卡',
          type: 'credit',
          repaymentDay: 18,
          repaymentAccountId: 'acct-debit',
          autoRepay: true,
        })
      );
    });
  });

  it('displays repayment day, auto repay status, and repayment account in AccountDetailSubPage', () => {
    const handleTransfer = vi.fn();
    render(
      <AccountDetailSubPage
        account={mockCreditAccount}
        transactions={[]}
        categories={[]}
        accounts={[mockDebitAccount, mockCreditAccount]}
        onOpenTransfer={handleTransfer}
      />
    );

    expect(screen.getByText('当前欠款')).toBeInTheDocument();
    expect(screen.getByText('-¥2800.00')).toBeInTheDocument();
    expect(screen.getByText('信用账户 · 海淘专用')).toBeInTheDocument();
    expect(screen.getByText('额度 ¥50000.00 · 剩余可用 ¥47200.00')).toBeInTheDocument();
    expect(screen.getByText('每月 25 日')).toBeInTheDocument();
    expect(screen.queryByText('每月账单日')).not.toBeInTheDocument();
    expect(screen.getByText('招商银行储蓄卡')).toBeInTheDocument();
    expect(screen.getByText('已开启')).toBeInTheDocument();
    expect(screen.getByText('账户还款')).toBeInTheDocument();
  });

  it('toggles auto repay switch in AccountDetailSubPage when handler is provided', () => {
    const handleToggleAutoRepay = vi.fn().mockResolvedValue(undefined);
    render(
      <AccountDetailSubPage
        account={mockCreditAccount}
        transactions={[]}
        categories={[]}
        accounts={[mockDebitAccount, mockCreditAccount]}
        onToggleAutoRepay={handleToggleAutoRepay}
      />
    );

    const autoRepaySwitch = screen.getByRole('switch', { name: '自动还款' });
    expect(autoRepaySwitch).toBeInTheDocument();
    expect(autoRepaySwitch).toBeChecked();

    fireEvent.click(autoRepaySwitch);
    expect(handleToggleAutoRepay).toHaveBeenCalledWith(mockCreditAccount, false);
  });

  it('passes empty string for note when clearing optional note during account edit', async () => {
    const handleUpdate = vi.fn().mockResolvedValue(undefined);
    const handleClose = vi.fn();

    render(
      <CreateAccountModal
        isOpen={true}
        onClose={handleClose}
        editingAccount={mockCreditAccount}
        accounts={[mockDebitAccount, mockCreditAccount]}
        onSubmit={vi.fn()}
        onUpdate={handleUpdate}
      />
    );

    const noteInput = screen.getByPlaceholderText('添加备注');
    expect(noteInput).toHaveValue('海淘专用');
    fireEvent.change(noteInput, { target: { value: '' } });

    fireEvent.click(screen.getByText('保存修改'));

    await waitFor(() => {
      expect(handleUpdate).toHaveBeenCalledWith(
        'acct-credit',
        expect.objectContaining({
          name: '招行经典白金卡',
          note: '',
        })
      );
    });
  });
});
