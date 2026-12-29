import React, { Suspense, lazy, useCallback, useState, useEffect, useRef, useMemo } from 'react';
import { XIcon as X, TrashIcon as Trash2 } from '@phosphor-icons/react';
import { useLedgerStore } from '../../stores/useLedgerStore';
import { useCategoryStore } from '../../stores/useCategoryStore';
import { useAccountStore } from '../../stores/useAccountStore';
import { usePreferenceStore } from '../../stores/usePreferenceStore';
import { useOverlayStore } from '../../stores/useOverlayStore';
import { evaluateArithmetic } from '../../utils/math';
import { yuanToCents, centsToYuan } from '../../domain/finance/balanceCalculator';
import { isFutureTransactionDate } from '../../domain/finance/plannedTransaction';
import { predictFrequentCategory } from '../../domain/category/categoryPredictor';
import type { VoucherAttachment, Transaction } from '../../types/transaction';
import { toast } from '../../stores/useToastStore';
import { confirmAction } from '../../stores/useConfirmStore';
import { TransactionKeypad } from './TransactionKeypad';
import { CategoryStampGrid } from './CategoryStampGrid';

const VoucherPreviewModal = lazy(() => import('./VoucherPreviewModal'));
import { LOAN_FLOW_OPTIONS } from './loanFlowOptions';
import { TransactionMetaBar } from './TransactionMetaBar';
import { useCalculatorInput, triggerHaptic } from './useCalculatorInput';
import { SegToggle } from '../ui/SegToggle';
import { PaperButton } from '../ui/PaperButton';
import { PaperIconButton } from '../ui/PaperIconButton';
import { PaperInput } from '../ui/PaperInput';
import { CalculatorAmountDisplay } from '../ui/CalculatorAmountDisplay';
import { PaperDatePickerModal } from '../ui/PaperDatePickerModal';
import { cn } from '../../utils/cn';
import { useSheetDismissGesture } from '../../hooks/useSheetDismissGesture';
import { useVirtualKeyboardOffset } from '../../hooks/useVirtualKeyboardOffset';
import { readVoucherFile } from '../../utils/voucherFile';
import {
  addDaysToDate,
  combineLocalDateTimeToIso,
  formatTime,
  nowTime,
  todayDate,
} from '../../utils/date';

export interface AddTransactionModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingTransaction?: Transaction | null;
  initialExt?: Record<string, unknown>;
  onSuccess?: (txId: string, txDate?: string) => void;
}

const TX_TYPE_OPTIONS: Array<{ value: 'expense' | 'income' | 'loan'; label: string }> = [
  { value: 'expense', label: '支出' },
  { value: 'income', label: '收入' },
  { value: 'loan', label: '借贷' },
];

export const AddTransactionModal: React.FC<AddTransactionModalProps> = ({
  isOpen,
  onClose,
  editingTransaction,
  initialExt,
  onSuccess,
}) => {
  const recordTransaction = useLedgerStore((s) => s.recordTransaction);
  const updateTransaction = useLedgerStore((s) => s.updateTransaction);
  const deleteTransaction = useLedgerStore((s) => s.deleteTransaction);
  const settlementSummary = useLedgerStore((s) => s.settlementSummary);
  const allTransactions = useLedgerStore((s) => s.transactions);
  const categories = useCategoryStore((s) => s.categories);
  const accounts = useAccountStore((s) => s.accounts);

  const [txType, setTxType] = useState<'expense' | 'income' | 'loan'>('expense');
  const {
    expr,
    setExpr,
    getLatestExpr,
    hasOperator,
    trailingOperator,
    evaluatedVal,
    handleDigit,
    handleOperator,
    handleBackspace,
    handleClear,
  } = useCalculatorInput('0');
  const [selectedCatId, setSelectedCatId] = useState<string>('');
  const [selectedAcctId, setSelectedAcctId] = useState<string>('');
  const [dateStr, setDateStr] = useState<string>('');
  const [timeStr, setTimeStr] = useState<string>(nowTime);
  const [note, setNote] = useState<string>('');
  const [isReimbursable, setIsReimbursable] = useState(false);
  const [offsetTransactionId, setOffsetTransactionId] = useState<string | undefined>(undefined);
  const [voucher, setVoucher] = useState<VoucherAttachment | null>(null);
  const [relatedLoanId, setRelatedLoanId] = useState<string>('none');
  const [ext, setExt] = useState<Record<string, unknown>>({});
  const isReimbursementEnabled = usePreferenceStore((s) => s.isReimbursementEnabled);
  const isAmortizationEnabled = usePreferenceStore((s) => s.isAmortizationEnabled);
  const [amortizeMonths, setAmortizeMonths] = useState<number | null>(null);
  const [isCustomAmortize, setIsCustomAmortize] = useState(false);
  const [customAmortizeInput, setCustomAmortizeInput] = useState('');

  type ActiveTray = 'none' | 'acct' | 'datetime' | 'voucher' | 'amortize' | 'offset';
  const [activeTray, setActiveTray] = useState<ActiveTray>('none');
  const [isVoucherPreviewOpen, setIsVoucherPreviewOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [continuousSavedCount, setContinuousSavedCount] = useState(0);

  const isAcctTrayOpen = activeTray === 'acct';
  const isDateTimePickerOpen = activeTray === 'datetime';
  const isVoucherTrayOpen = activeTray === 'voucher';
  const isAmortizeTrayOpen = activeTray === 'amortize';
  const isOffsetTrayOpen = activeTray === 'offset';

  const closePluginTrays = () => {
    setExt((prev) => {
      let changed = false;
      const next: Record<string, unknown> = { ...prev };
      for (const [k, v] of Object.entries(prev)) {
        if (v && typeof v === 'object' && (v as { isTrayOpen?: boolean }).isTrayOpen) {
          next[k] = { ...(v as Record<string, unknown>), isTrayOpen: false };
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  };

  const toggleNativeTray = (tray: Exclude<ActiveTray, 'none'>) => {
    closePluginTrays();
    setActiveTray((prev) => (prev === tray ? 'none' : tray));
  };

  const fileInputRef = useRef<HTMLInputElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const isSubmittingRef = useRef(false);

  const {
    shouldRender,
    backdropRef,
    sheetRef,
    isClosingRef,
    closeWithAnimation,
  } = useSheetDismissGesture({
    isOpen,
    onClose,
    maxThreshold: 110,
    onAfterClose: () => {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
      setContinuousSavedCount(0);
    },
  });

  useEffect(() => {
    if (!isOpen) return;
    useOverlayStore.getState().incrementModal();
    return () => {
      useOverlayStore.getState().decrementModal();
    };
  }, [isOpen]);

  const {
    isKeyboardOpen,
    collapseKeypad,
  } = useVirtualKeyboardOffset({
    enabled: shouldRender && isOpen,
    overlayRef,
    sheetRef,
  });

  const offsetSummaryMap = useMemo(() => {
    const map = new Map<string, number>();
    if (!isOpen || txType !== 'income') return map;
    for (const t of allTransactions) {
      if (t.type === 'income' && t.offsetTransactionId) {
        if (editingTransaction && t.id === editingTransaction.id) continue;
        const cur = map.get(t.offsetTransactionId) || 0;
        map.set(t.offsetTransactionId, cur + t.amount);
      }
    }
    return map;
  }, [isOpen, txType, allTransactions, editingTransaction]);

  const candidateExpenses = useMemo(() => {
    if (!isOpen || txType !== 'income') return [];

    const baseDate = dateStr || todayDate();
    const startDate = addDaysToDate(baseDate, -30);
    const endDate = addDaysToDate(baseDate, 30);

    return allTransactions
      .filter((t) => {
        if (t.type !== 'expense') return false;

        if (offsetTransactionId && t.id === offsetTransactionId) return true;

        const alreadyOffset = offsetSummaryMap.get(t.id) || 0;
        const remaining = Math.max(0, t.amount - alreadyOffset);

        if (remaining <= 0) return false;

        if (t.isReimbursable) return true;

        return typeof t.date === 'string' && t.date >= startDate && t.date <= endDate;
      })
      .sort((a, b) => {
        if (offsetTransactionId) {
          if (a.id === offsetTransactionId) return -1;
          if (b.id === offsetTransactionId) return 1;
        }

        if (a.isReimbursable && !b.isReimbursable) return -1;
        if (!a.isReimbursable && b.isReimbursable) return 1;

        return (b.date || '').localeCompare(a.date || '');
      });
  }, [isOpen, allTransactions, txType, dateStr, offsetTransactionId, offsetSummaryMap]);

  const selectedOffsetTx = useMemo(() => {
    if (!offsetTransactionId) return null;
    return allTransactions.find((t) => t.id === offsetTransactionId) || null;
  }, [offsetTransactionId, allTransactions]);

  const handleSelectOffsetExpense = (expenseTx: Transaction) => {
    setOffsetTransactionId(expenseTx.id);
    setActiveTray('none');

    const expenseCat = categories.find((c) => c.id === expenseTx.categoryId);
    const originTitle = expenseTx.note || expenseCat?.name || '支出';
    if (!note.trim()) {
      setNote(expenseTx.isReimbursable ? `报销回款 · ${originTitle}` : `AA回款 · ${originTitle}`);
    }

    const alreadyOffset = offsetSummaryMap.get(expenseTx.id) || 0;
    const remaining = Math.max(0, expenseTx.amount - alreadyOffset);

    const currentVal = evaluateArithmetic(expr);
    if ((!currentVal || currentVal === 0) && remaining > 0) {
      setExpr(centsToYuan(remaining));
    }
  };

  const handleClearOffsetExpense = () => {
    setOffsetTransactionId(undefined);
    setActiveTray('none');
  };

  const prevIsOpenRef = useRef(false);
  const prevEditingIdRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const wasOpen = prevIsOpenRef.current;
    prevIsOpenRef.current = isOpen;
    const currentEditingId = editingTransaction?.id;
    const editingChanged = currentEditingId !== prevEditingIdRef.current;
    prevEditingIdRef.current = currentEditingId;

    if (isOpen && (!wasOpen || editingChanged)) {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
      setActiveTray('none');
      setIsVoucherPreviewOpen(false);
      setContinuousSavedCount(0);

      if (editingTransaction) {
        let initialType: 'expense' | 'income' | 'loan' = 'expense';
        if (editingTransaction.type === 'loan') {
          initialType = 'loan';
        } else if (editingTransaction.type === 'income') {
          initialType = 'income';
        }
        setTxType(initialType);
        setExpr(centsToYuan(editingTransaction.amount));
        setSelectedCatId(editingTransaction.categoryId);
        setSelectedAcctId(editingTransaction.accountId);
        setDateStr(editingTransaction.date);
        setExt({ ...(editingTransaction.ext || {}) });

        const existingAmortize = editingTransaction.ext?.amortize as { enabled?: boolean; months?: number } | undefined;
        const initialMonths = existingAmortize?.enabled && existingAmortize.months ? existingAmortize.months : null;
        setAmortizeMonths(initialMonths);
        const isStandard = initialMonths === null || [3, 6, 12, 24, 36].includes(initialMonths);
        setIsCustomAmortize(!isStandard && initialMonths !== null);
        setCustomAmortizeInput(initialMonths && !isStandard ? String(initialMonths) : '');

        setTimeStr(formatTime(editingTransaction.createdAt) || '12:00');

        setNote(editingTransaction.note || '');
        setIsReimbursable(Boolean(editingTransaction.isReimbursable));
        setOffsetTransactionId(editingTransaction.offsetTransactionId);
        setVoucher(editingTransaction.voucher || null);
        setRelatedLoanId(editingTransaction.relatedLoanId || 'none');
      } else {
        setDateStr(todayDate());
        setTimeStr(nowTime());
        setTxType('expense');
        setExpr('0');
        setNote('');
        setIsReimbursable(false);
        setOffsetTransactionId(undefined);
        setVoucher(null);
        setRelatedLoanId('none');
        setAmortizeMonths(null);
        setIsCustomAmortize(false);
        setCustomAmortizeInput('');
        setExt({ ...(initialExt || {}) });
        setSelectedCatId('');
      }
    }
  }, [isOpen, editingTransaction, initialExt, setExpr]);

  const currentCategories = useMemo(() => {
    if (txType === 'loan') return [];
    const active = categories
      .filter((c) => c.type === txType && !c.isArchived)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    if (editingTransaction && editingTransaction.type === txType) {
      const archivedCurrent = categories.find(
        (c) =>
          c.id === editingTransaction.categoryId &&
          c.type === txType &&
          Boolean(c.isArchived)
      );
      if (archivedCurrent && !active.some((c) => c.id === archivedCurrent.id)) {
        return [...active, archivedCurrent];
      }
    }
    return active;
  }, [categories, txType, editingTransaction]);

  const selectedLoanFlow = useMemo(() => {
    return LOAN_FLOW_OPTIONS.find((item) => item.id === selectedCatId) || LOAN_FLOW_OPTIONS[0];
  }, [selectedCatId]);

  useEffect(() => {
    if (txType !== 'loan' || selectedLoanFlow.role !== 'repayment' || relatedLoanId === 'none') {
      return;
    }
    const pendingLoans = settlementSummary?.pendingLoans || [];
    const matched = pendingLoans.find((l) => l.id === relatedLoanId);
    if (matched && matched.loanDirection !== selectedLoanFlow.direction) {
      setRelatedLoanId('none');
    }
  }, [txType, selectedLoanFlow.role, selectedLoanFlow.direction, relatedLoanId, settlementSummary]);

  const selectableAccounts = useMemo(() => {
    const active = accounts.filter((a) => !a.isArchived);
    if (editingTransaction) {
      const archivedOrig = accounts.find(
        (a) => a.id === editingTransaction.accountId && Boolean(a.isArchived)
      );
      if (archivedOrig && !active.some((a) => a.id === archivedOrig.id)) {
        return [...active, archivedOrig];
      }
    }
    return active;
  }, [accounts, editingTransaction]);

  useEffect(() => {
    if (!isOpen) return;
    if (txType === 'loan') {
      const isValidLoan = LOAN_FLOW_OPTIONS.some((item) => item.id === selectedCatId);
      if (!isValidLoan) {
        setSelectedCatId(LOAN_FLOW_OPTIONS[0].id);
      }
      return;
    }

    if (currentCategories.length > 0) {
      const exists = currentCategories.some((c) => c.id === selectedCatId);
      if (!exists && (!editingTransaction || editingTransaction.type !== txType)) {
        const predictedCatId = predictFrequentCategory({
          transactions: allTransactions,
          categories: currentCategories,
          txType,
          targetTime: timeStr,
        });
        setSelectedCatId(predictedCatId || currentCategories[0].id);
      }
    }
  }, [isOpen, txType, currentCategories, selectedCatId, editingTransaction, allTransactions, timeStr]);

  useEffect(() => {
    setActiveTray('none');
    closePluginTrays();
    setExt((prev) => {
      if (!('owned-items' in prev)) return prev;
      const owned = prev['owned-items'] as { itemRole?: string; createNewItem?: boolean } | undefined;
      let incompatible = false;
      if (txType === 'loan') {
        incompatible = true;
      } else if (txType === 'expense') {
        incompatible = owned?.itemRole === 'sell' || owned?.itemRole === 'profit';
      } else if (txType === 'income') {
        incompatible =
          Boolean(owned?.createNewItem) ||
          owned?.itemRole === 'buy' ||
          owned?.itemRole === 'maintenance';
      }
      if (!incompatible) return prev;
      const rest = { ...prev };
      delete rest['owned-items'];
      return rest;
    });
  }, [txType]);

  useEffect(() => {
    if (
      selectableAccounts.length > 0 &&
      (!selectedAcctId || !selectableAccounts.some((a) => a.id === selectedAcctId))
    ) {
      setSelectedAcctId(selectableAccounts[0].id);
    }
  }, [selectableAccounts, selectedAcctId]);

  const handleSubmit = async (keepOpen = false) => {
    if (isSubmittingRef.current || isClosingRef.current) return;
    triggerHaptic('confirm');
    const finalAmountYuan = evaluateArithmetic(getLatestExpr());
    const amountCents = yuanToCents(finalAmountYuan);

    if (amountCents <= 0) {
      toast.warning('请输入有效的记账金额');
      return;
    }

    if (!selectedAcctId) {
      toast.warning('请选择结算资金账户');
      return;
    }

    if (!selectedCatId) {
      toast.warning('请选择账单分类');
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    let closing = false;
    try {
      const createdAtISO = combineLocalDateTimeToIso(dateStr, timeStr);
      const loanPayload =
        txType === 'loan'
          ? {
              loanDirection: selectedLoanFlow.direction,
              loanRole: selectedLoanFlow.role,
              relatedLoanId:
                selectedLoanFlow.role === 'repayment' && relatedLoanId !== 'none'
                  ? relatedLoanId
                  : undefined,
            }
          : {
              loanDirection: undefined,
              loanRole: undefined,
              relatedLoanId: undefined,
            };

      const finalExt: Record<string, unknown> = { ...ext };
      if (txType === 'expense' && amortizeMonths && amortizeMonths > 1) {
        finalExt.amortize = {
          enabled: true,
          months: amortizeMonths,
          startMonth: dateStr.slice(0, 7),
        };
      } else {
        delete finalExt.amortize;
      }

      if (editingTransaction) {
        await updateTransaction(editingTransaction.id, {
          type: txType,
          amount: amountCents,
          accountId: selectedAcctId,
          categoryId: selectedCatId,
          date: dateStr,
          note: note.trim() || undefined,
          isReimbursable: txType === 'expense' ? isReimbursable : undefined,
          offsetTransactionId: txType === 'income' ? offsetTransactionId : undefined,
          voucher: voucher || undefined,
          ...loanPayload,
          ext: Object.keys(finalExt).length > 0 ? finalExt : undefined,
          createdAt: createdAtISO,
        });

        onSuccess?.(editingTransaction.id, dateStr);
        closing = true;
        closeWithAnimation(240);
        return;
      }

      const newTx = await recordTransaction({
        type: txType,
        amount: amountCents,
        accountId: selectedAcctId,
        categoryId: selectedCatId,
        date: dateStr,
        note: note.trim() || undefined,
        isReimbursable: txType === 'expense' ? isReimbursable : undefined,
        offsetTransactionId: txType === 'income' ? offsetTransactionId : undefined,
        voucher: voucher || undefined,
        ...loanPayload,
        ext: Object.keys(finalExt).length > 0 ? finalExt : undefined,
        createdAt: createdAtISO,
      });

      onSuccess?.(newTx.id, dateStr);

      if (keepOpen) {
        setContinuousSavedCount((c) => c + 1);
        setExpr('0');
        setNote('');
        setOffsetTransactionId(undefined);
        setActiveTray('none');
        setVoucher(null);
        setExt({});
        setIsReimbursable(false);
        setAmortizeMonths(null);
        setIsCustomAmortize(false);
        setCustomAmortizeInput('');
      } else {
        closing = true;
        closeWithAnimation(240);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      if (!closing) {
        isSubmittingRef.current = false;
        setIsSubmitting(false);
      }
    }
  };

  const editingAmortizeMonths = useMemo(() => {
    const cfg = editingTransaction?.ext?.amortize as { enabled?: boolean; months?: number } | undefined;
    return cfg?.enabled && typeof cfg.months === 'number' && cfg.months > 1 ? cfg.months : null;
  }, [editingTransaction]);

  const handleDelete = async () => {
    if (!editingTransaction) return;
    const confirmed = await confirmAction({
      title: editingAmortizeMonths ? '删除分期原账' : '删除便签',
      message: editingAmortizeMonths
        ? `确定要删除这笔分期原账吗？删除将移除全部 ${editingAmortizeMonths} 期分期记录。`
        : '确定要删除这笔便签记录吗？',
      confirmText: '确认删除',
      isDestructive: true,
    });
    if (!confirmed) return;
    try {
      await deleteTransaction(editingTransaction.id);
      closeWithAnimation(240);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '删除失败');
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const nextVoucher = await readVoucherFile(file);
      setVoucher(nextVoucher);
      setActiveTray('none');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '读取凭证失败');
    }
  };

  const setExtKey = useCallback((key: string, value: unknown) => {
    setExt((prev) => ({ ...prev, [key]: value }));
  }, []);

  const closeOtherTrays = useCallback(() => {
    setActiveTray('none');
  }, []);

  const amountCentsForContext = evaluatedVal > 0 ? yuanToCents(evaluatedVal) : 0;

  const modalContext = useMemo(
    () => ({
      txType,
      dateStr,
      timeStr,
      amountCents: amountCentsForContext,
      ext,
      setExt,
      setExtKey,
      accounts,
      categories,
      selectedAcctId,
      selectedCatId,
      closeOtherTrays,
      isOpen,
      editingTransaction,
    }),
    [
      txType,
      dateStr,
      timeStr,
      amountCentsForContext,
      ext,
      setExtKey,
      accounts,
      categories,
      selectedAcctId,
      selectedCatId,
      closeOtherTrays,
      isOpen,
      editingTransaction,
    ]
  );

  if (!shouldRender) return null;

  const currentYear = todayDate().slice(0, 4);
  let formattedDateStr = '';
  if (dateStr) {
    formattedDateStr = dateStr.slice(0, 4) === currentYear ? dateStr.slice(5) : dateStr;
  }
  const isPlannedDate = isFutureTransactionDate(dateStr);

  const isAnyTrayOpen =
    activeTray !== 'none' ||
    Boolean((ext?.['owned-items'] as { isTrayOpen?: boolean } | undefined)?.isTrayOpen);

  return (
    <div
      ref={overlayRef}
      className={cn(
        'fixed inset-0 z-50 flex items-end justify-center select-none',
        isOpen ? 'pointer-events-auto' : 'pointer-events-none'
      )}
      role="dialog"
      aria-modal="true"
    >
      <div
        ref={backdropRef}
        className="fixed inset-0 bg-stone-900/32 opacity-0 will-change-[opacity]"
        onClick={() => closeWithAnimation(240)}
        aria-hidden="true"
      />

      <div
        ref={sheetRef}
        className="transaction-sheet relative flex w-full max-w-[430px] flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          data-sheet-upper="true"
          className={cn(
            'transaction-sheet-upper relative z-10 flex w-full flex-col',
            'paper-sawtooth-top border-t border-(--rule-hairline) bg-(--paper-sheet) shadow-[0_-20px_28px_-10px_rgba(0,0,0,0.22)]'
          )}
        >
          <div className="washi-tape absolute -top-3 left-1/2 z-30 -translate-x-1/2 shadow-xs" />
          <div
            aria-hidden="true"
            className="modern-sheet-grabber mx-auto mt-2 hidden h-1 w-9 rounded-full bg-(--ink-tertiary)/30"
          />

          <div className="flex items-center justify-between gap-2 border-b border-(--rule-hairline)/60 px-3.5 pt-3 pb-1">
            <div className="shrink-0">
              <SegToggle
                options={TX_TYPE_OPTIONS}
                value={txType}
                onChange={setTxType}
                size="sm"
                fullWidth={false}
              />
            </div>

            <div className="flex min-w-0 items-center gap-1.5">
              {!editingTransaction && continuousSavedCount > 0 && (
                <span className="shrink-0 rounded-(--badge-radius) bg-(--color-income-bg) px-1.5 py-0.5 font-mono text-[10px] font-semibold text-(--color-income) tabular-nums">
                  已记 {continuousSavedCount} 笔
                </span>
              )}
              {editingAmortizeMonths && (
                <span className="shrink-0 rounded-(--badge-radius) bg-(--paper-sunken) px-1.5 py-0.5 font-mono text-[10px] font-medium text-(--ink-secondary) tabular-nums">
                  分期 {editingAmortizeMonths} 期
                </span>
              )}
              {editingTransaction && (
                <PaperButton
                  type="button"
                  variant="danger-ghost"
                  size="xs"
                  leftIcon={<Trash2 className="stroke-1.8 size-3.5" />}
                  onClick={handleDelete}
                  title="删除此笔账单"
                >
                  删除
                </PaperButton>
              )}

              <PaperIconButton
                icon={X}
                size="sm"
                variant="ghost"
                onClick={() => closeWithAnimation(240)}
                title="收拢便签"
                aria-label="收拢便签"
              />
            </div>
          </div>

          <CalculatorAmountDisplay
            expr={expr}
            hasOperator={hasOperator}
            evaluatedVal={evaluatedVal}
            symbolClassName={txType === 'income' ? 'text-(--color-income)' : 'text-(--ink-tertiary)'}
          />

          <CategoryStampGrid
            txType={txType}
            categories={currentCategories}
            selectedCatId={selectedCatId}
            selectedLoanFlowId={selectedLoanFlow.id}
            isCompact={isAnyTrayOpen || isKeyboardOpen}
            disableHeightTransition={isKeyboardOpen}
            onSelectCategory={setSelectedCatId}
          />

          <TransactionMetaBar
            txType={txType}
            expr={expr}
            accounts={selectableAccounts}
            categories={categories}
            selectedAcctId={selectedAcctId}
            onSelectAccount={(acctId) => {
              setSelectedAcctId(acctId);
              setActiveTray('none');
            }}
            formattedDateStr={formattedDateStr}
            timeStr={timeStr}
            isPlannedDate={isPlannedDate}
            isReimbursementEnabled={isReimbursementEnabled}
            isReimbursable={isReimbursable}
            onToggleReimbursable={() => {
              setIsReimbursable((prev) => !prev);
            }}
            isAmortizationEnabled={isAmortizationEnabled}
            amortizeMonths={amortizeMonths}
            isCustomAmortize={isCustomAmortize}
            customAmortizeInput={customAmortizeInput}
            onSelectAmortizeMonths={(optMonths) => {
              setAmortizeMonths(optMonths);
              setIsCustomAmortize(false);
              setCustomAmortizeInput('');
              setActiveTray('none');
            }}
            onCustomAmortizeToggle={(active, initVal) => {
              setIsCustomAmortize(active);
              setCustomAmortizeInput(initVal);
            }}
            onCustomAmortizeChange={(val) => {
              const sanitized = val.replace(/[^\d]/g, '').slice(0, 3);
              setCustomAmortizeInput(sanitized);
              const num = parseInt(sanitized, 10);
              if (Number.isFinite(num) && num >= 2 && num <= 120) {
                setAmortizeMonths(num);
              } else {
                setAmortizeMonths(null);
              }
            }}
            onCloseAmortizeTray={() => setActiveTray('none')}
            voucher={voucher}
            onRemoveVoucher={() => {
              setVoucher(null);
              setActiveTray('none');
            }}
            onOpenVoucherPreview={() => setIsVoucherPreviewOpen(true)}
            fileInputRef={fileInputRef}
            onFileChange={handleFileChange}
            offsetTransactionId={offsetTransactionId}
            selectedOffsetTx={selectedOffsetTx}
            candidateExpenses={candidateExpenses}
            offsetSummaryMap={offsetSummaryMap}
            onSelectOffsetExpense={handleSelectOffsetExpense}
            onClearOffsetExpense={handleClearOffsetExpense}
            loanDirection={selectedLoanFlow.direction}
            loanRole={selectedLoanFlow.role}
            settlementSummary={settlementSummary}
            relatedLoanId={relatedLoanId}
            onChangeRelatedLoanId={setRelatedLoanId}
            isAcctTrayOpen={isAcctTrayOpen}
            onToggleAcctTray={() => toggleNativeTray('acct')}
            isDateTimePickerOpen={isDateTimePickerOpen}
            onOpenDateTimePicker={() => {
              closePluginTrays();
              setActiveTray('datetime');
            }}
            isVoucherTrayOpen={isVoucherTrayOpen}
            onToggleVoucherTray={() => toggleNativeTray('voucher')}
            isAmortizeTrayOpen={isAmortizeTrayOpen}
            onToggleAmortizeTray={() => toggleNativeTray('amortize')}
            isOffsetTrayOpen={isOffsetTrayOpen}
            onToggleOffsetTray={() => toggleNativeTray('offset')}
            modalContext={modalContext}
          />

          <div className="px-4 py-2">
            <PaperInput
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="添加备注..."
              variant="ghost"
              size="sm"
              className="rounded-none border-0 border-b border-dashed border-(--rule-hairline) px-0 py-1 transition-colors focus-within:border-(--ink-tertiary) focus-within:bg-transparent"
              inputClassName="text-xs text-(--ink-primary) placeholder:text-(--ink-faint)"
            />
          </div>
        </div>

        <div
          data-sheet-keypad="true"
          className={cn(
            'relative z-0 w-full',
            collapseKeypad && 'hidden'
          )}
        >
          <TransactionKeypad
            onDigit={handleDigit}
            onOperator={handleOperator}
            onBackspace={handleBackspace}
            onClear={handleClear}
            onSubmit={handleSubmit}
            trailingOperator={trailingOperator}
            isEditing={Boolean(editingTransaction)}
            isSubmitting={isSubmitting}
          />
        </div>
      </div>

      {isVoucherPreviewOpen && voucher && (
        <Suspense fallback={null}>
          <VoucherPreviewModal
            voucher={voucher}
            onClose={() => setIsVoucherPreviewOpen(false)}
          />
        </Suspense>
      )}

      <PaperDatePickerModal
        isOpen={isDateTimePickerOpen}
        onClose={() => setActiveTray('none')}
        mode="datetime"
        value={dateStr && timeStr ? `${dateStr} ${timeStr}` : (dateStr || '')}
        onChange={(val) => {
          const parts = val.split(' ');
          if (parts[0]) setDateStr(parts[0]);
          if (parts[1]) setTimeStr(parts[1]);
        }}
      />
    </div>
  );
};

export default AddTransactionModal;
