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
    billingDay: 5,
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
    expect(screen.queryByText('每月出账日')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /账单日与自动还款/ }));

    expect(screen.getByText('每月出账日')).toBeInTheDocument();
    expect(screen.getByText('每月还款日')).toBeInTheDocument();
    expect(screen.getByText('自动还款')).toBeInTheDocument();

    const nameInput = screen.getByPlaceholderText('输入信用账户名称');
    fireEvent.change(nameInput, { target: { value: '广发信用卡' } });

    const noteInput = screen.getByPlaceholderText('添加备注');
    fireEvent.change(noteInput, { target: { value: '出差专用卡' } });

    // Cannot turn on autoRepay before billingDay, repaymentDay, and repaymentAccountId are all set
    const autoRepaySwitch = screen.getByRole('switch', { name: '自动还款' });
    fireEvent.click(autoRepaySwitch);
    expect(autoRepaySwitch).not.toBeChecked();

    const billingDayBtn = screen.getByText('每月出账日').closest('div')!.querySelector('button')!;
    fireEvent.click(billingDayBtn);
    fireEvent.click(screen.getByRole('button', { name: '1' }));

    const repaymentDayBtn = screen.getByText('每月还款日').closest('div')!.querySelector('button')!;
    fireEvent.click(repaymentDayBtn);
    fireEvent.click(screen.getByRole('button', { name: '18' }));

    fireEvent.click(screen.getByRole('button', { name: mockDebitAccount.name }));

    fireEvent.click(autoRepaySwitch);
    expect(autoRepaySwitch).toBeChecked();

    const submitBtn = screen.getByText('确认创建');
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(handleSubmit).toHaveBeenCalledWith(
        expect.objectContaining({
          name: '广发信用卡',
          note: '出差专用卡',
          type: 'credit',
          billingDay: 1,
          repaymentDay: 18,
          repaymentAccountId: 'acct-debit',
          autoRepay: true,
        })
      );
    });
  });

  it('displays billing day, repayment day, auto repay status, and repayment account in AccountDetailSubPage', () => {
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
    expect(screen.getAllByText('-¥2800.00').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('月度欠款走势')).toBeInTheDocument();
    expect(screen.getByText('信用账户')).toBeInTheDocument();
    expect(screen.getByText('海淘专用')).toBeInTheDocument();
    expect(screen.getByText('额度 ¥50000.00')).toBeInTheDocument();
    expect(screen.getByText('剩余可用 ¥47200.00')).toBeInTheDocument();
    expect(screen.getByText('每月 5 日')).toBeInTheDocument();
    expect(screen.getByText('每月 25 日')).toBeInTheDocument();
    expect(screen.getByText('招商银行储蓄卡')).toBeInTheDocument();
    expect(screen.getByText('已开启')).toBeInTheDocument();
    expect(screen.getByText('账户还款')).toBeInTheDocument();
  });

  it('blocks enabling auto repay in AccountDetailSubPage when billingDay is missing', () => {
    const handleToggleAutoRepay = vi.fn().mockResolvedValue(undefined);
    const incompleteCredit: Account = {
      ...mockCreditAccount,
      billingDay: undefined,
      autoRepay: false,
    };
    render(
      <AccountDetailSubPage
        account={incompleteCredit}
        transactions={[]}
        categories={[]}
        accounts={[mockDebitAccount, incompleteCredit]}
        onToggleAutoRepay={handleToggleAutoRepay}
      />
    );

    fireEvent.click(screen.getByRole('switch', { name: '自动还款' }));
    expect(handleToggleAutoRepay).not.toHaveBeenCalled();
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

  it('clears repaymentDay and disables autoRepay when clicking 清除设置 during edit', async () => {
    const handleUpdate = vi.fn().mockResolvedValue(undefined);

    render(
      <CreateAccountModal
        isOpen={true}
        onClose={vi.fn()}
        editingAccount={mockCreditAccount}
        accounts={[mockDebitAccount, mockCreditAccount]}
        onSubmit={vi.fn()}
        onUpdate={handleUpdate}
      />
    );

    const repaymentDayBtn = screen.getByText('每月还款日').closest('div')!.querySelector('button')!;
    fireEvent.click(repaymentDayBtn);
    fireEvent.click(screen.getByRole('button', { name: '清除设置' }));

    expect(screen.getByRole('switch', { name: '自动还款' })).not.toBeChecked();

    fireEvent.click(screen.getByText('保存修改'));

    await waitFor(() => {
      expect(handleUpdate).toHaveBeenCalledWith(
        'acct-credit',
        expect.objectContaining({
          billingDay: 5,
          repaymentDay: undefined,
          autoRepay: false,
        })
      );
    });
  });
});
