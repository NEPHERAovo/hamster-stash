import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DotSeparated } from '../../src/components/ui/DotSeparated';
import { TransactionMetaBar } from '../../src/components/ledger/TransactionMetaBar';
import type { Account } from '../../src/types/account';

describe('DotSeparated', () => {
  it('filters falsy values while preserving 0 and inserts separators only between visible items', () => {
    const showHidden = false;
    const { container } = render(
      <DotSeparated className="meta-row" separatorClassName="custom-sep">
        <span>第一项</span>
        {showHidden && <span>隐藏项</span>}
        {null}
        {undefined}
        {''}
        <span>{0}</span>
        <span>第三项</span>
      </DotSeparated>
    );

    const seps = container.querySelectorAll('.custom-sep');
    expect(seps).toHaveLength(2);
    expect(seps[0]).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('第一项')).toBeInTheDocument();
    expect(screen.getByText('0')).toBeInTheDocument();
    expect(screen.getByText('第三项')).toBeInTheDocument();
  });

  it('flattens React fragments and avoids consecutive or trailing separators', () => {
    const showB = false;
    const { container } = render(
      <DotSeparated as="span" separatorClassName="sep">
        <span>A</span>
        <>
          {showB && <span>B</span>}
          <span>C</span>
        </>
        <>
          {null}
        </>
      </DotSeparated>
    );

    expect(container.firstElementChild?.tagName).toBe('SPAN');
    const seps = container.querySelectorAll('.sep');
    expect(seps).toHaveLength(1);
  });

  it('supports as="fragment" without adding a wrapper element', () => {
    const { container } = render(
      <div className="outer">
        <DotSeparated as="fragment" separatorClassName="frag-sep">
          <span>X</span>
          <span>Y</span>
        </DotSeparated>
      </div>
    );

    const outer = container.querySelector('.outer');
    expect(outer?.children).toHaveLength(3);
    expect(outer?.querySelectorAll('.frag-sep')).toHaveLength(1);
  });
});

describe('TransactionMetaBar separator regression', () => {
  const accounts: Account[] = [
    {
      id: 'acct_1',
      name: '微信零钱',
      type: 'savings',
      balance: 10000,
      currency: 'CNY',
      icon: 'wallet',
      sortOrder: 1,
      createdAt: '',
      updatedAt: '',
    },
  ];

  const baseProps = {
    txType: 'expense' as const,
    expr: '100',
    accounts,
    categories: [],
    selectedAcctId: 'acct_1',
    onSelectAccount: vi.fn(),
    formattedDateStr: '12月1日',
    timeStr: '10:30',
    isReimbursementEnabled: false,
    isReimbursable: false,
    onToggleReimbursable: vi.fn(),
    isAmortizationEnabled: true,
    amortizeMonths: null,
    isCustomAmortize: false,
    customAmortizeInput: '',
    onSelectAmortizeMonths: vi.fn(),
    onCustomAmortizeToggle: vi.fn(),
    onCustomAmortizeChange: vi.fn(),
    voucher: null,
    onRemoveVoucher: vi.fn(),
    onOpenVoucherPreview: vi.fn(),
    fileInputRef: { current: null },
    onFileChange: vi.fn(),
    offsetTransactionId: undefined,
    selectedOffsetTx: null,
    candidateExpenses: [],
    offsetSummaryMap: new Map<string, number>(),
    onSelectOffsetExpense: vi.fn(),
    onClearOffsetExpense: vi.fn(),
    loanRole: 'origin' as const,
    relatedLoanId: 'none',
    onChangeRelatedLoanId: vi.fn(),
    isAcctTrayOpen: false,
    onToggleAcctTray: vi.fn(),
    isDateTimePickerOpen: false,
    onOpenDateTimePicker: vi.fn(),
    isVoucherTrayOpen: false,
    onToggleVoucherTray: vi.fn(),
    isAmortizeTrayOpen: false,
    onToggleAmortizeTray: vi.fn(),
    isOffsetTrayOpen: false,
    onToggleOffsetTray: vi.fn(),
    modalContext: {},
  };

  it('renders a single separator between date and installment when reimbursement is disabled', () => {
    const { container } = render(<TransactionMetaBar {...baseProps} />);

    const bar = container.querySelector('.metadata-bar');
    expect(bar).not.toBeNull();
    const childClasses = Array.from(bar!.children).map((el) =>
      el.classList.contains('metadata-sep') ? 'SEP' : 'CHIP'
    );
    expect(childClasses).toEqual(['CHIP', 'SEP', 'CHIP', 'SEP', 'CHIP']);
  });

  it('renders no trailing separator when both reimbursement and amortization are disabled', () => {
    const { container } = render(
      <TransactionMetaBar {...baseProps} isAmortizationEnabled={false} />
    );

    const bar = container.querySelector('.metadata-bar');
    expect(bar).not.toBeNull();
    const childClasses = Array.from(bar!.children).map((el) =>
      el.classList.contains('metadata-sep') ? 'SEP' : 'CHIP'
    );
    expect(childClasses).toEqual(['CHIP', 'SEP', 'CHIP']);
  });
});
