import React from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { AddTransactionModal } from '../../src/components/ledger/AddTransactionModal';
import { usePreferenceStore } from '../../src/stores/usePreferenceStore';
import { useAccountStore } from '../../src/stores/useAccountStore';
import { useCategoryStore } from '../../src/stores/useCategoryStore';
import { useLedgerStore } from '../../src/stores/useLedgerStore';
import type { Account } from '../../src/types/account';
import type { Category } from '../../src/types/category';
import type { Transaction } from '../../src/types/transaction';
import { todayDate, addDaysToToday, combineLocalDateTimeToIso } from '../../src/utils/date';

describe('AddTransactionModal - Amortization (分期支出)', () => {
  const mockAccount: Account = {
    id: 'acct_1',
    name: '招商银行',
    type: 'savings',
    balance: 500000,
    currency: 'CNY',
    icon: 'wallet',
    sortOrder: 1,
    createdAt: '',
    updatedAt: '',
  };

  const mockCategory: Category = {
    id: 'cat_rent',
    name: '房租',
    type: 'expense',
    icon: 'home',
    color: '#fff',
    sortOrder: 1,
    createdAt: '',
    updatedAt: '',
  };

  beforeEach(() => {
    useAccountStore.setState({ accounts: [mockAccount] });
    useCategoryStore.setState({ categories: [mockCategory] });
    usePreferenceStore.setState({ isAmortizationEnabled: false, isReimbursementEnabled: false });
  });

  it('分期支出开关关闭时，不展示分期微胶囊', () => {
    render(<AddTransactionModal isOpen={true} onClose={vi.fn()} />);
    expect(screen.queryByText('分期')).not.toBeInTheDocument();
  });

  it('分期支出开关开启时，展示分期微胶囊并支持选择分期期数', async () => {
    usePreferenceStore.setState({ isAmortizationEnabled: true });
    const recordSpy = vi.fn().mockResolvedValue({ id: 'new_tx' });
    useLedgerStore.setState({ recordTransaction: recordSpy });

    render(<AddTransactionModal isOpen={true} onClose={vi.fn()} />);

    const amortizeBtn = screen.getByText('分期');
    expect(amortizeBtn).toBeInTheDocument();

    fireEvent.click(amortizeBtn);

    expect(screen.getByText('3期')).toBeInTheDocument();
    expect(screen.getByText('6期')).toBeInTheDocument();
    expect(screen.getByText('12期')).toBeInTheDocument();
    expect(screen.getByText('24期')).toBeInTheDocument();
    expect(screen.getByText('36期')).toBeInTheDocument();
    expect(screen.getByText('自定义')).toBeInTheDocument();

    fireEvent.click(screen.getByText('6期'));

    expect(screen.getByText('分期: 6期')).toBeInTheDocument();

    fireEvent.click(screen.getByText('6'));
    fireEvent.click(screen.getByText('0'));
    fireEvent.click(screen.getByText('0'));
    fireEvent.click(screen.getByText('0'));

    const submitBtn = screen.getByText('完成');
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(recordSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'expense',
          amount: 600000,
          ext: expect.objectContaining({
            amortize: expect.objectContaining({
              enabled: true,
              months: 6,
            }),
          }),
        })
      );
    });
  });

  it('分期支出支持自定义期数', async () => {
    usePreferenceStore.setState({ isAmortizationEnabled: true });
    const recordSpy = vi.fn().mockResolvedValue({ id: 'new_tx' });
    useLedgerStore.setState({ recordTransaction: recordSpy });

    render(<AddTransactionModal isOpen={true} onClose={vi.fn()} />);

    fireEvent.click(screen.getByText('分期'));
    fireEvent.click(screen.getByText('自定义'));

    const customInput = screen.getByPlaceholderText('期数');
    fireEvent.change(customInput, { target: { value: '5' } });

    expect(screen.getByText('分期: 5期')).toBeInTheDocument();

    fireEvent.click(screen.getByText('5'));
    fireEvent.click(screen.getByText('0'));
    fireEvent.click(screen.getByText('0'));
    fireEvent.click(screen.getByText('0'));

    fireEvent.click(screen.getByText('完成'));

    await waitFor(() => {
      expect(recordSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          type: 'expense',
          amount: 500000,
          ext: expect.objectContaining({
            amortize: expect.objectContaining({
              enabled: true,
              months: 5,
            }),
          }),
        })
      );
    });
  });

  it('triggers smooth close on CloseWatcher onclose event (Android system back)', () => {
    vi.useFakeTimers();
    let watcherInstance: { onclose: (() => void) | null; destroy: () => void } | null = null;
    class MockCloseWatcher {
      onclose: (() => void) | null = null;
      destroy = vi.fn();
      constructor() {
        // eslint-disable-next-line @typescript-eslint/no-this-alias
        watcherInstance = this;
      }
    }
    const origCloseWatcher = window.CloseWatcher;
    window.CloseWatcher = MockCloseWatcher as unknown as typeof window.CloseWatcher;

    try {
      const handleClose = vi.fn();
      render(<AddTransactionModal isOpen={true} onClose={handleClose} />);

      expect(watcherInstance).not.toBeNull();
      expect(handleClose).not.toHaveBeenCalled();

      act(() => {
        watcherInstance?.onclose?.();
      });

      expect(handleClose).not.toHaveBeenCalled();

      act(() => {
        vi.advanceTimersByTime(250);
      });

      expect(handleClose).toHaveBeenCalledTimes(1);
    } finally {
      if (origCloseWatcher) {
        window.CloseWatcher = origCloseWatcher;
      } else {
        delete (window as unknown as { CloseWatcher?: unknown }).CloseWatcher;
      }
      vi.useRealTimers();
    }
  });

  it('filters offset candidates for income based on record date [-30d, +30d] and long-cycle reimbursables', async () => {
    const today = todayDate();
    const mockTxs: Transaction[] = [
      {
        id: 'tx_old_reimb',
        type: 'expense',
        amount: 80000,
        categoryId: 'cat_rent',
        accountId: 'acct_1',
        date: addDaysToToday(-75), // 75 days before today
        note: '远期出差机酒',
        isReimbursable: true,
        createdAt: `${addDaysToToday(-75)}T00:00:00.000Z`,
        updatedAt: `${addDaysToToday(-75)}T00:00:00.000Z`,
      },
      {
        id: 'tx_near_meal',
        type: 'expense',
        amount: 15000,
        categoryId: 'cat_rent',
        accountId: 'acct_1',
        date: addDaysToToday(-5), // 5 days before today (within 30d)
        note: '周末聚餐',
        createdAt: `${addDaysToToday(-5)}T00:00:00.000Z`,
        updatedAt: `${addDaysToToday(-5)}T00:00:00.000Z`,
      },
      {
        id: 'tx_far_routine',
        type: 'expense',
        amount: 20000,
        categoryId: 'cat_rent',
        accountId: 'acct_1',
        date: addDaysToToday(-61), // 61 days before today (outside 30d, non-reimbursable)
        note: '旧日用采购',
        createdAt: `${addDaysToToday(-61)}T00:00:00.000Z`,
        updatedAt: `${addDaysToToday(-61)}T00:00:00.000Z`,
      },
      {
        id: 'tx_fully_offset',
        type: 'expense',
        amount: 10000,
        categoryId: 'cat_rent',
        accountId: 'acct_1',
        date: addDaysToToday(-3),
        note: '已平账聚餐',
        createdAt: `${addDaysToToday(-3)}T00:00:00.000Z`,
        updatedAt: `${addDaysToToday(-3)}T00:00:00.000Z`,
      },
      {
        id: 'tx_offsetting_income',
        type: 'income',
        amount: 10000,
        categoryId: 'cat_rent',
        accountId: 'acct_1',
        offsetTransactionId: 'tx_fully_offset',
        date: today,
        createdAt: `${today}T00:00:00.000Z`,
        updatedAt: `${today}T00:00:00.000Z`,
      },
    ];

    useLedgerStore.setState({ transactions: mockTxs });

    render(
      <AddTransactionModal
        isOpen={true}
        onClose={vi.fn()}
      />
    );

    // Switch to income
    fireEvent.click(screen.getByText('收入'));

    // Open offset tray
    const offsetChip = screen.getByText('抵扣支出');
    fireEvent.click(offsetChip);

    // Reimbursable expense from 75 days ago should be visible
    expect(screen.getByText('远期出差机酒')).toBeInTheDocument();
    // Near routine meal (5 days ago) should be visible
    expect(screen.getByText('周末聚餐')).toBeInTheDocument();
    // Far routine expense (>30 days ago, non-reimbursable) should be filtered out
    expect(screen.queryByText('旧日用采购')).not.toBeInTheDocument();
    // Fully offset expense should be filtered out
    expect(screen.queryByText('已平账聚餐')).not.toBeInTheDocument();

    // Selecting the reimbursable expense should auto-fill remaining amount and note
    fireEvent.click(screen.getByText('远期出差机酒'));

    // The display expression should be 800.00 (80000 cents = 800 yuan)
    expect(screen.getByText('800.00')).toBeInTheDocument();
    expect(screen.getByText('抵扣 · 远期出差机酒')).toBeInTheDocument();
  });

  it('dynamically shrinks category container height when a tray is opened', () => {
    const { container } = render(
      <AddTransactionModal
        isOpen={true}
        onClose={vi.fn()}
      />
    );

    const categoryWrapper = container.querySelector('.category-grid')?.parentElement;
    expect(categoryWrapper).toBeInTheDocument();
    expect(categoryWrapper?.className).toContain('max-h-[16vh]');
    expect(categoryWrapper?.className).not.toContain('max-h-[13vh]');

    // Open account tray
    const acctChip = screen.getByText('招商银行');
    fireEvent.click(acctChip);

    // Category wrapper shrinks to 13vh
    expect(categoryWrapper?.className).toContain('max-h-[13vh]');
    expect(categoryWrapper?.className).not.toContain('max-h-[16vh]');
  });

  it('maintains fixed cell layout dimensions without border jumping between selected and unselected categories', () => {
    const expenseFood: Category = {
      id: 'cat_food',
      name: '餐饮',
      type: 'expense',
      icon: 'utensils',
      color: '#fff',
      sortOrder: 2,
      createdAt: '',
      updatedAt: '',
    };
    useCategoryStore.setState({ categories: [mockCategory, expenseFood] });

    render(<AddTransactionModal isOpen={true} onClose={vi.fn()} />);

    const rentBtn = screen.getByText('房租').closest('button');
    const foodBtn = screen.getByText('餐饮').closest('button');

    expect(rentBtn).toBeInTheDocument();
    expect(foodBtn).toBeInTheDocument();

    expect(rentBtn?.className).toContain('bg-(--paper-sunken)');
    expect(foodBtn?.className).toContain('bg-transparent');
    expect(rentBtn?.className).toContain('px-1 py-2');
    expect(foodBtn?.className).toContain('px-1 py-2');

    fireEvent.click(foodBtn!);

    expect(foodBtn?.className).toContain('bg-(--paper-sunken)');
    expect(rentBtn?.className).toContain('bg-transparent');
    expect(foodBtn?.className).toContain('px-1 py-2');
    expect(rentBtn?.className).toContain('px-1 py-2');
  });

  describe('Time-based Frequent Category Prediction', () => {
    const expenseTransit: Category = {
      id: 'cat_transit',
      name: '交通',
      type: 'expense',
      icon: 'bus',
      color: '#fff',
      sortOrder: 1,
      createdAt: '',
      updatedAt: '',
    };
    const expenseFood: Category = {
      id: 'cat_food',
      name: '餐饮',
      type: 'expense',
      icon: 'fork-knife',
      color: '#fff',
      sortOrder: 2,
      createdAt: '',
      updatedAt: '',
    };
    const incomeSalary: Category = {
      id: 'cat_salary',
      name: '工资',
      type: 'income',
      icon: 'money',
      color: '#fff',
      sortOrder: 1,
      createdAt: '',
      updatedAt: '',
    };
    const incomePartTime: Category = {
      id: 'cat_parttime',
      name: '兼职',
      type: 'income',
      icon: 'laptop',
      color: '#fff',
      sortOrder: 2,
      createdAt: '',
      updatedAt: '',
    };

    beforeEach(() => {
      useCategoryStore.setState({
        categories: [expenseTransit, expenseFood, incomeSalary, incomePartTime],
      });
      useAccountStore.setState({ accounts: [mockAccount] });
      usePreferenceStore.setState({ isAmortizationEnabled: false, isReimbursementEnabled: false });
    });

    it('defaults to high-frequency category predicted for current time slot when creating a new transaction', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date(2026, 10, 24, 8, 20, 0));

      const morningDate = '2026-11-20';
      const noonDate = '2026-11-20';
      const historicalTxs: Transaction[] = [
        {
          id: 'tx_transit_1',
          type: 'expense',
          amount: 500,
          categoryId: 'cat_transit',
          accountId: 'acct_1',
          date: morningDate,
          createdAt: combineLocalDateTimeToIso(morningDate, '08:15'),
          updatedAt: combineLocalDateTimeToIso(morningDate, '08:15'),
        },
        {
          id: 'tx_transit_2',
          type: 'expense',
          amount: 600,
          categoryId: 'cat_transit',
          accountId: 'acct_1',
          date: morningDate,
          createdAt: combineLocalDateTimeToIso(morningDate, '08:25'),
          updatedAt: combineLocalDateTimeToIso(morningDate, '08:25'),
        },
        {
          id: 'tx_food_1',
          type: 'expense',
          amount: 3500,
          categoryId: 'cat_food',
          accountId: 'acct_1',
          date: noonDate,
          createdAt: combineLocalDateTimeToIso(noonDate, '12:30'),
          updatedAt: combineLocalDateTimeToIso(noonDate, '12:30'),
        },
        {
          id: 'tx_food_2',
          type: 'expense',
          amount: 4000,
          categoryId: 'cat_food',
          accountId: 'acct_1',
          date: noonDate,
          createdAt: combineLocalDateTimeToIso(noonDate, '12:45'),
          updatedAt: combineLocalDateTimeToIso(noonDate, '12:45'),
        },
      ];

      useLedgerStore.setState({ transactions: historicalTxs });
      const recordSpy = vi.fn().mockResolvedValue({ id: 'new_tx' });
      useLedgerStore.setState({ recordTransaction: recordSpy });

      try {
        render(<AddTransactionModal isOpen={true} onClose={vi.fn()} />);

        fireEvent.click(screen.getByText('5'));
        fireEvent.click(screen.getByText('完成'));

        await waitFor(() => {
          expect(recordSpy).toHaveBeenCalledWith(
            expect.objectContaining({
              type: 'expense',
              categoryId: 'cat_transit',
            })
          );
        });
      } finally {
        vi.useRealTimers();
      }
    });

    it('defaults to high-frequency income category when switching to income type', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date(2026, 10, 24, 20, 15, 0));

      const eveningDate = '2026-11-20';
      const morningDate = '2026-11-20';
      const historicalTxs: Transaction[] = [
        {
          id: 'tx_income_salary_1',
          type: 'income',
          amount: 1000000,
          categoryId: 'cat_salary',
          accountId: 'acct_1',
          date: morningDate,
          createdAt: combineLocalDateTimeToIso(morningDate, '10:00'),
          updatedAt: combineLocalDateTimeToIso(morningDate, '10:00'),
        },
        {
          id: 'tx_income_parttime_1',
          type: 'income',
          amount: 50000,
          categoryId: 'cat_parttime',
          accountId: 'acct_1',
          date: eveningDate,
          createdAt: combineLocalDateTimeToIso(eveningDate, '20:10'),
          updatedAt: combineLocalDateTimeToIso(eveningDate, '20:10'),
        },
      ];

      useLedgerStore.setState({ transactions: historicalTxs });
      const recordSpy = vi.fn().mockResolvedValue({ id: 'new_tx' });
      useLedgerStore.setState({ recordTransaction: recordSpy });

      try {
        render(<AddTransactionModal isOpen={true} onClose={vi.fn()} />);

        fireEvent.click(screen.getByText('收入'));
        fireEvent.click(screen.getByText('5'));
        fireEvent.click(screen.getByText('完成'));

        await waitFor(() => {
          expect(recordSpy).toHaveBeenCalledWith(
            expect.objectContaining({
              type: 'income',
              categoryId: 'cat_parttime',
            })
          );
        });
      } finally {
        vi.useRealTimers();
      }
    });

    it('retains existing transaction category when opening in edit mode', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      vi.setSystemTime(new Date(2026, 10, 24, 8, 20, 0));

      const historicalTxs: Transaction[] = [
        {
          id: 'tx_transit_1',
          type: 'expense',
          amount: 500,
          categoryId: 'cat_transit',
          accountId: 'acct_1',
          date: '2026-11-20',
          createdAt: combineLocalDateTimeToIso('2026-11-20', '08:15'),
          updatedAt: combineLocalDateTimeToIso('2026-11-20', '08:15'),
        },
      ];

      useLedgerStore.setState({ transactions: historicalTxs });
      const updateSpy = vi.fn().mockResolvedValue({ id: 'edit_tx' });
      useLedgerStore.setState({ updateTransaction: updateSpy });

      const editingTx: Transaction = {
        id: 'edit_tx',
        type: 'expense',
        amount: 2500,
        categoryId: 'cat_food',
        accountId: 'acct_1',
        date: '2026-11-20',
        createdAt: combineLocalDateTimeToIso('2026-11-20', '08:20'),
        updatedAt: combineLocalDateTimeToIso('2026-11-20', '08:20'),
      };

      try {
        render(<AddTransactionModal isOpen={true} onClose={vi.fn()} editingTransaction={editingTx} />);

        fireEvent.click(screen.getByText('保存'));

        await waitFor(() => {
          expect(updateSpy).toHaveBeenCalledWith(
            'edit_tx',
            expect.objectContaining({
              type: 'expense',
              categoryId: 'cat_food',
            })
          );
        });
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('Record Another ("再记一笔")', () => {
    it('clears amount and note but preserves date, time, and category when clicking 再记一笔', async () => {
      const recordSpy = vi.fn().mockImplementation(async (payload) => {
        useAccountStore.setState({ accounts: [{ ...mockAccount, balance: mockAccount.balance - payload.amount }] });
        return { id: 'new_tx', ...payload };
      });
      useLedgerStore.setState({ recordTransaction: recordSpy });

      render(<AddTransactionModal isOpen={true} onClose={vi.fn()} />);

      fireEvent.click(screen.getByText('5'));
      fireEvent.click(screen.getByText('0'));

      const noteInput = screen.getByPlaceholderText('添加备注...');
      fireEvent.change(noteInput, { target: { value: '午餐咖啡' } });

      const continueBtn = screen.getByText('再记一笔');
      fireEvent.click(continueBtn);

      await waitFor(() => {
        expect(recordSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            amount: 5000,
            note: '午餐咖啡',
            categoryId: 'cat_rent',
          })
        );
      });

      expect(noteInput).toHaveValue('');
      expect(screen.getAllByText('0').length).toBeGreaterThanOrEqual(2);

      fireEvent.click(screen.getByText('2'));
      fireEvent.click(screen.getByText('0'));
      fireEvent.click(continueBtn);

      await waitFor(() => {
        expect(recordSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            amount: 2000,
            note: undefined,
            categoryId: 'cat_rent',
          })
        );
      });
    });
  });

  describe('Keypad Dual Operators and Direct Submission', () => {
    it('supports clicking + / × to toggle between addition and multiplication and records directly on 完成', async () => {
      const recordSpy = vi.fn().mockResolvedValue({ id: 'new_tx' });
      useLedgerStore.setState({ recordTransaction: recordSpy });

      render(<AddTransactionModal isOpen={true} onClose={vi.fn()} />);

      fireEvent.click(screen.getByRole('button', { name: '1' }));
      fireEvent.click(screen.getByRole('button', { name: '0' }));

      const addMulBtn = screen.getByTitle('加法与乘法运算');
      fireEvent.click(addMulBtn);
      fireEvent.click(addMulBtn);

      fireEvent.click(screen.getByRole('button', { name: '5' }));

      const submitBtn = screen.getByRole('button', { name: '完成' });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(recordSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            amount: 5000,
            categoryId: 'cat_rent',
          })
        );
      });
    });

    it('supports clicking − / ÷ to toggle between subtraction and division', async () => {
      const recordSpy = vi.fn().mockResolvedValue({ id: 'new_tx' });
      useLedgerStore.setState({ recordTransaction: recordSpy });

      render(<AddTransactionModal isOpen={true} onClose={vi.fn()} />);

      fireEvent.click(screen.getByRole('button', { name: '6' }));
      fireEvent.click(screen.getByRole('button', { name: '0' }));

      const subDivBtn = screen.getByTitle('减法与除法运算');
      fireEvent.click(subDivBtn);
      fireEvent.click(subDivBtn);

      fireEvent.click(screen.getByRole('button', { name: '3' }));

      const submitBtn = screen.getByRole('button', { name: '完成' });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(recordSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            amount: 2000,
            categoryId: 'cat_rent',
          })
        );
      });
    });

    it('renders loan category options grouped by direction without flow hint subtitles', () => {
      render(<AddTransactionModal isOpen={true} onClose={vi.fn()} />);

      const loanTabBtn = screen.getByRole('button', { name: '借贷' });
      fireEvent.click(loanTabBtn);

      const lendOut = screen.getByRole('button', { name: '借给他人' });
      const loanRepay = screen.getByRole('button', { name: '收回还款' });
      const borrowIn = screen.getByRole('button', { name: '向人借款' });
      const debtClear = screen.getByRole('button', { name: '偿还欠款' });

      expect(lendOut).toBeInTheDocument();
      expect(loanRepay).toBeInTheDocument();
      expect(borrowIn).toBeInTheDocument();
      expect(debtClear).toBeInTheDocument();

      expect(
        lendOut.compareDocumentPosition(loanRepay) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      expect(
        loanRepay.compareDocumentPosition(borrowIn) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      expect(
        borrowIn.compareDocumentPosition(debtClear) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();

      expect(screen.queryByText('流出')).toBeNull();
      expect(screen.queryByText('流入')).toBeNull();

      useLedgerStore.setState({
        settlementSummary: {
          lendPendingAmount: 10000,
          borrowPendingAmount: 0,
          reimbPendingAmount: 0,
          installmentPendingAmount: 0,
          netPendingAmount: 10000,
          pendingLoans: [
            {
              id: 'loan_lend_1',
              type: 'loan',
              amount: 10000,
              accountId: 'acct_1',
              categoryId: 'cat_lend_out',
              date: todayDate(),
              loanDirection: 'lend',
              loanRole: 'origin',
              loanParty: '小张',
              createdAt: `${todayDate()}T10:00:00.000Z`,
              updatedAt: `${todayDate()}T10:00:00.000Z`,
            },
          ],
          pendingReimbursements: [],
          activeInstallments: [],
        },
      });
      fireEvent.click(loanRepay);
      const relatedLoanLabel = screen.getByText('关联借据:');
      expect(relatedLoanLabel).toHaveClass('shrink-0', 'whitespace-nowrap');
    });

    it('guards against double-tap duplicate submission while async submit is in flight', async () => {
      let resolveSubmit!: (val: { id: string }) => void;
      const recordSpy = vi.fn().mockImplementation(
        () => new Promise<{ id: string }>((resolve) => {
          resolveSubmit = resolve;
        })
      );
      useLedgerStore.setState({ recordTransaction: recordSpy });

      render(<AddTransactionModal isOpen={true} onClose={vi.fn()} />);

      fireEvent.click(screen.getByRole('button', { name: '5' }));
      const submitBtn = screen.getByRole('button', { name: '完成' });

      fireEvent.click(submitBtn);
      fireEvent.click(submitBtn);

      expect(recordSpy).toHaveBeenCalledTimes(1);

      await act(async () => {
        resolveSubmit({ id: 'tx_single' });
      });
    });

    it('keeps an archived category visible and selected when editing a historical transaction', () => {
      const archivedCat: Category = {
        id: 'cat_archived_legacy',
        name: '已停用分类',
        type: 'expense',
        icon: 'squares-four',
        color: '#ccc',
        sortOrder: 9,
        isArchived: true,
        createdAt: '',
        updatedAt: '',
      };
      useCategoryStore.setState({ categories: [mockCategory, archivedCat] });

      const historicalTx: Transaction = {
        id: 'tx_archived_cat',
        type: 'expense',
        amount: 3200,
        accountId: 'acct_1',
        categoryId: 'cat_archived_legacy',
        date: todayDate(),
        createdAt: `${todayDate()}T10:00:00.000Z`,
        updatedAt: `${todayDate()}T10:00:00.000Z`,
      };

      render(
        <AddTransactionModal
          isOpen={true}
          onClose={vi.fn()}
          editingTransaction={historicalTx}
        />
      );

      const archivedBtn = screen.getByRole('button', { name: '已停用分类' });
      expect(archivedBtn).toBeInTheDocument();
      expect(archivedBtn.className).toContain('font-semibold');
    });

    it('labels future-dated transactions as planned in the modal without extra toggles', () => {
      const futureDate = addDaysToToday(7);
      const futureTx: Transaction = {
        id: 'tx_future_edit',
        type: 'expense',
        amount: 320000,
        accountId: 'acct_1',
        categoryId: 'cat_rent',
        date: futureDate,
        isPlanned: true,
        createdAt: `${futureDate}T09:00:00.000Z`,
        updatedAt: `${futureDate}T09:00:00.000Z`,
      };

      render(
        <AddTransactionModal
          isOpen={true}
          onClose={vi.fn()}
          editingTransaction={futureTx}
        />
      );

      expect(screen.getByText(/· 待入账/)).toBeInTheDocument();
    });
  });

  describe('Virtual Keyboard Isolation for Note Input', () => {
    it('collapses keypad and keeps only solid white clearance on iOS PWA without transparent transform gaps', () => {
      const originalInnerHeight = window.innerHeight;
      const originalVisualViewport = window.visualViewport;
      const originalUserAgent = navigator.userAgent;
      const originalVibrate = navigator.vibrate;
      const vvListeners = new Map<string, Set<EventListener>>();

      const mockVV = {
        height: 844,
        offsetTop: 0,
        addEventListener: (type: string, fn: EventListener) => {
          const set = vvListeners.get(type) ?? new Set();
          set.add(fn);
          vvListeners.set(type, set);
        },
        removeEventListener: (type: string, fn: EventListener) => {
          vvListeners.get(type)?.delete(fn);
        },
        dispatch: (type: string) => {
          vvListeners.get(type)?.forEach((fn) => fn(new Event(type)));
        },
      };

      Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 844 });
      Object.defineProperty(window, 'visualViewport', { configurable: true, writable: true, value: mockVV });
      Object.defineProperty(navigator, 'vibrate', { configurable: true, writable: true, value: undefined });
      Object.defineProperty(navigator, 'userAgent', {
        configurable: true,
        value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
      });

      try {
        const { container } = render(<AddTransactionModal isOpen={true} onClose={vi.fn()} />);

        const upperEl = container.querySelector<HTMLElement>('[data-sheet-upper="true"]');
        const keypadEl = container.querySelector<HTMLElement>('[data-sheet-keypad="true"]');
        expect(upperEl).not.toBeNull();
        expect(keypadEl).not.toBeNull();

        const noteInput = screen.getByPlaceholderText('添加备注...');
        act(() => {
          noteInput.focus();
          fireEvent.focusIn(noteInput);
          mockVV.height = 504;
          mockVV.offsetTop = 340;
          mockVV.dispatch('resize');
        });

        expect(keypadEl?.className).toContain('hidden');
        expect(upperEl?.style.transform).toBe('');
        expect(upperEl?.style.paddingBottom).toBe('80px');

        const categoryWrapper = container.querySelector('.category-grid')?.parentElement;
        expect(categoryWrapper?.className).toContain('max-h-[13vh]');
        expect(categoryWrapper?.className).not.toContain('transition-[max-height]');

        act(() => {
          mockVV.height = 504;
          mockVV.offsetTop = 0;
          mockVV.dispatch('resize');
        });

        expect(upperEl?.style.transform).toBe('');
        expect(upperEl?.style.paddingBottom).toBe('80px');

        act(() => {
          noteInput.blur();
          fireEvent.focusOut(noteInput);
          mockVV.height = 844;
          mockVV.offsetTop = 0;
          mockVV.dispatch('resize');
        });

        expect(keypadEl?.className).not.toContain('hidden');
        expect(upperEl?.style.paddingBottom).toBe('');
      } finally {
        Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: originalInnerHeight });
        Object.defineProperty(window, 'visualViewport', { configurable: true, writable: true, value: originalVisualViewport });
        Object.defineProperty(navigator, 'vibrate', { configurable: true, writable: true, value: originalVibrate });
        Object.defineProperty(navigator, 'userAgent', { configurable: true, value: originalUserAgent });
      }
    });

    it('collapses keypad with zero extra safe-area padding on Android (resizes-content and resizes-visual)', () => {
      const originalInnerHeight = window.innerHeight;
      const originalVisualViewport = window.visualViewport;
      const originalUserAgent = navigator.userAgent;
      const originalVibrate = navigator.vibrate;
      const vvListeners = new Map<string, Set<EventListener>>();

      const mockVV = {
        height: 844,
        offsetTop: 0,
        addEventListener: (type: string, fn: EventListener) => {
          const set = vvListeners.get(type) ?? new Set();
          set.add(fn);
          vvListeners.set(type, set);
        },
        removeEventListener: (type: string, fn: EventListener) => {
          vvListeners.get(type)?.delete(fn);
        },
        dispatch: (type: string) => {
          vvListeners.get(type)?.forEach((fn) => fn(new Event(type)));
        },
      };

      Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 844 });
      Object.defineProperty(window, 'visualViewport', { configurable: true, writable: true, value: mockVV });
      Object.defineProperty(navigator, 'vibrate', { configurable: true, writable: true, value: undefined });
      Object.defineProperty(navigator, 'userAgent', {
        configurable: true,
        value: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36',
      });

      try {
        const { container } = render(<AddTransactionModal isOpen={true} onClose={vi.fn()} />);

        const overlayEl = container.querySelector<HTMLElement>('[role="dialog"]');
        const upperEl = container.querySelector<HTMLElement>('[data-sheet-upper="true"]');
        const keypadEl = container.querySelector<HTMLElement>('[data-sheet-keypad="true"]');
        const noteInput = screen.getByPlaceholderText('添加备注...');

        Object.defineProperty(overlayEl!, 'clientHeight', { configurable: true, value: 844 });

        act(() => {
          noteInput.focus();
          fireEvent.focusIn(noteInput);
          Object.defineProperty(overlayEl!, 'clientHeight', { configurable: true, value: 520 });
          Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 520 });
          mockVV.height = 520;
          window.dispatchEvent(new Event('resize'));
        });

        expect(keypadEl?.className).toContain('hidden');
        expect(upperEl?.style.transform).toBe('');
        expect(upperEl?.style.paddingBottom).toBe('');

        act(() => {
          Object.defineProperty(overlayEl!, 'clientHeight', { configurable: true, value: 844 });
          Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: 844 });
          mockVV.height = 520;
          mockVV.offsetTop = 0;
          mockVV.dispatch('resize');
        });

        expect(keypadEl?.className).toContain('hidden');
        expect(upperEl?.style.transform).toBe('');
        expect(upperEl?.style.paddingBottom).toBe('');

        act(() => {
          mockVV.height = 844;
          window.dispatchEvent(new Event('resize'));
        });

        expect(keypadEl?.className).not.toContain('hidden');
        expect(upperEl?.style.paddingBottom).toBe('');
      } finally {
        Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: originalInnerHeight });
        Object.defineProperty(window, 'visualViewport', { configurable: true, writable: true, value: originalVisualViewport });
        Object.defineProperty(navigator, 'vibrate', { configurable: true, writable: true, value: originalVibrate });
        Object.defineProperty(navigator, 'userAgent', { configurable: true, value: originalUserAgent });
      }
    });

    it('submits the latest amount even when digits and submit fire synchronously in rapid succession', async () => {
      const recordSpy = vi.fn().mockResolvedValue({ id: 'tx_fast' });
      useLedgerStore.setState({ recordTransaction: recordSpy });

      render(<AddTransactionModal isOpen={true} onClose={vi.fn()} />);

      const btn1 = screen.getByRole('button', { name: '1' });
      const btn2 = screen.getByRole('button', { name: '2' });
      const btn3 = screen.getByRole('button', { name: '3' });
      const submitBtn = screen.getByRole('button', { name: '完成' });

      fireEvent.pointerDown(btn1, { pointerId: 1, pointerType: 'touch' });
      fireEvent.pointerDown(btn2, { pointerId: 2, pointerType: 'touch' });
      fireEvent.pointerDown(btn3, { pointerId: 3, pointerType: 'touch' });
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(recordSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            amount: 12300,
          })
        );
      });
    });

    it('keeps sheet visible with transform none after open animation settles (no fallback to CSS translate3d 100%)', () => {
      vi.useFakeTimers();
      try {
        const { container } = render(<AddTransactionModal isOpen={true} onClose={vi.fn()} />);
        const sheetEl = container.querySelector<HTMLElement>('.transaction-sheet');
        expect(sheetEl).not.toBeNull();

        act(() => {
          vi.advanceTimersByTime(360);
        });

        expect(sheetEl?.style.transform).toBe('none');
      } finally {
        vi.useRealTimers();
      }
    });

    it('renders positive, negative, and zero account balances with distinct colors in account selector', () => {
      useAccountStore.setState({
        accounts: [
          {
            id: 'acct_pos',
            name: '工资卡',
            type: 'savings',
            balance: 125000,
            currency: 'CNY',
            icon: 'wallet',
            sortOrder: 1,
            createdAt: '',
            updatedAt: '',
          },
          {
            id: 'acct_neg',
            name: '信用卡',
            type: 'credit',
            balance: -36800,
            currency: 'CNY',
            icon: 'credit-card',
            sortOrder: 2,
            createdAt: '',
            updatedAt: '',
          },
          {
            id: 'acct_zero',
            name: '空卡',
            type: 'savings',
            balance: 0,
            currency: 'CNY',
            icon: 'wallet',
            sortOrder: 3,
            createdAt: '',
            updatedAt: '',
          },
        ],
      });

      render(<AddTransactionModal isOpen={true} onClose={vi.fn()} />);

      fireEvent.click(screen.getByRole('button', { name: '工资卡' }));

      const posBal = screen.getByText('¥1250.00');
      const negBal = screen.getByText('-¥368.00');
      const zeroBal = screen.getByText('¥0.00');

      expect(posBal.className).toContain('text-(--color-income)');
      expect(negBal.className).toContain('text-(--color-expense)');
      expect(zeroBal.className).toContain('text-(--ink-tertiary)');

      const selectedChip = posBal.closest('button');
      expect(selectedChip?.className).toContain('bg-(--color-accent-bg)');
    });
  });
});
