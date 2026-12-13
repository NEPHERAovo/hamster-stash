import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PaperclipIcon as Paperclip,
  CaretDownIcon as CaretDown,
  WalletIcon as Wallet,
  CreditCardIcon as CreditCard,
} from '@phosphor-icons/react';
import type { Account } from '../../types/account';
import type { Category } from '../../types/category';
import type { Transaction, VoucherAttachment } from '../../types/transaction';
import type { PendingSettlementSummary } from '../../domain/transaction/transactionService';
import { centsToYuan } from '../../domain/finance/balanceCalculator';
import { cn } from '../../utils/cn';
import { PaperButton } from '../ui/PaperButton';
import { PaperChip } from '../ui/PaperChip';
import { DotSeparated } from '../ui/DotSeparated';
import { PaperSelect } from '../ui/PaperSelect';
import { OffsetTrayPanel } from './OffsetTrayPanel';
import { AmortizeTrayPanel } from './AmortizeTrayPanel';
import { PluginSlot } from '../../plugin-sdk/components/PluginSlot';

export interface TransactionMetaBarProps {
  txType: 'expense' | 'income' | 'loan';
  expr: string;
  accounts: Account[];
  categories: Category[];
  selectedAcctId: string;
  onSelectAccount: (id: string) => void;
  formattedDateStr: string;
  timeStr: string;
  isPlannedDate?: boolean;
  isReimbursementEnabled: boolean;
  isReimbursable: boolean;
  onToggleReimbursable: () => void;
  isAmortizationEnabled: boolean;
  amortizeMonths: number | null;
  isCustomAmortize: boolean;
  customAmortizeInput: string;
  onSelectAmortizeMonths: (months: number | null) => void;
  onCustomAmortizeToggle: (active: boolean, initVal: string) => void;
  onCustomAmortizeChange: (val: string) => void;
  onCloseAmortizeTray?: () => void;
  voucher: VoucherAttachment | null;
  onRemoveVoucher: () => void;
  onOpenVoucherPreview: () => void;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  offsetTransactionId: string | undefined;
  selectedOffsetTx: Transaction | null;
  candidateExpenses: Transaction[];
  offsetSummaryMap: Map<string, number>;
  onSelectOffsetExpense: (tx: Transaction) => void;
  onClearOffsetExpense: () => void;
  loanDirection: 'lend' | 'borrow';
  loanRole: 'origin' | 'repayment';
  settlementSummary?: PendingSettlementSummary;
  relatedLoanId: string;
  onChangeRelatedLoanId: (id: string) => void;
  isAcctTrayOpen: boolean;
  onToggleAcctTray: () => void;
  isDateTimePickerOpen: boolean;
  onOpenDateTimePicker: () => void;
  isVoucherTrayOpen: boolean;
  onToggleVoucherTray: () => void;
  isAmortizeTrayOpen: boolean;
  onToggleAmortizeTray: () => void;
  isOffsetTrayOpen: boolean;
  onToggleOffsetTray: () => void;
  modalContext: Record<string, unknown>;
}

export const TransactionMetaBar: React.FC<TransactionMetaBarProps> = ({
  txType,
  expr,
  accounts,
  categories,
  selectedAcctId,
  onSelectAccount,
  formattedDateStr,
  timeStr,
  isPlannedDate = false,
  isReimbursementEnabled,
  isReimbursable,
  onToggleReimbursable,
  isAmortizationEnabled,
  amortizeMonths,
  isCustomAmortize,
  customAmortizeInput,
  onSelectAmortizeMonths,
  onCustomAmortizeToggle,
  onCustomAmortizeChange,
  onCloseAmortizeTray,
  voucher,
  onRemoveVoucher,
  onOpenVoucherPreview,
  fileInputRef,
  onFileChange,
  offsetTransactionId,
  selectedOffsetTx,
  candidateExpenses,
  offsetSummaryMap,
  onSelectOffsetExpense,
  onClearOffsetExpense,
  loanDirection,
  loanRole,
  settlementSummary,
  relatedLoanId,
  onChangeRelatedLoanId,
  isAcctTrayOpen,
  onToggleAcctTray,
  isDateTimePickerOpen,
  onOpenDateTimePicker,
  isVoucherTrayOpen,
  onToggleVoucherTray,
  isAmortizeTrayOpen,
  onToggleAmortizeTray,
  isOffsetTrayOpen,
  onToggleOffsetTray,
  modalContext,
}) => {
  const activeAccount = accounts.find((a) => a.id === selectedAcctId);
  const matchingPendingLoans = useMemo(() => {
    const all = settlementSummary?.pendingLoans || [];
    return all.filter((l) => l.loanDirection === loanDirection);
  }, [settlementSummary, loanDirection]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [overflowEdge, setOverflowEdge] = useState({ left: false, right: false });

  const syncOverflowEdge = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setOverflowEdge((prev) =>
      prev.left === left && prev.right === right ? prev : { left, right }
    );
  }, []);

  useEffect(() => {
    syncOverflowEdge();
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(syncOverflowEdge);
    observer.observe(el);
    return () => observer.disconnect();
  }, [
    syncOverflowEdge,
    txType,
    accounts,
    selectedAcctId,
    isReimbursementEnabled,
    isReimbursable,
    isAmortizationEnabled,
    amortizeMonths,
    voucher,
    selectedOffsetTx,
    isPlannedDate,
    modalContext,
  ]);

  return (
    <div className="space-y-1.5 border-y border-dashed border-(--rule-hairline) px-4 py-1.5">
      <div className="relative min-w-0">
        <div
          ref={scrollRef}
          onScroll={syncOverflowEdge}
          className="metadata-bar no-scrollbar flex min-w-0 flex-nowrap items-center justify-between gap-1 overflow-x-auto font-mono text-xs select-none"
        >
        <DotSeparated
          as="fragment"
          separatorClassName="metadata-sep text-(--ink-faint)"
        >
          <PaperChip
            selected={isAcctTrayOpen}
            rightIcon={
              <CaretDown
                className={cn('size-3.5 shrink-0 opacity-70 transition-transform', isAcctTrayOpen && 'rotate-180')}
                weight="bold"
              />
            }
            className="max-w-28 shrink-0"
            onClick={onToggleAcctTray}
          >
            <span className="max-w-20 truncate">{activeAccount?.name || '选择账户'}</span>
          </PaperChip>

          <PaperChip
            variant="default"
            selected={isDateTimePickerOpen}
            rightIcon={
              <CaretDown
                className={cn('size-3.5 shrink-0 opacity-70 transition-transform', isDateTimePickerOpen && 'rotate-180')}
                weight="bold"
              />
            }
            className="shrink-0"
            onClick={onOpenDateTimePicker}
          >
            <span className="shrink-0">
              {formattedDateStr} {timeStr}{isPlannedDate ? ' · 待入账' : ''}
            </span>
          </PaperChip>

          {txType === 'expense' && (
            <>
              {(isReimbursementEnabled || isReimbursable) && (
                <PaperChip
                  variant="expense"
                  selected={isReimbursable}
                  className="shrink-0"
                  onClick={onToggleReimbursable}
                >
                  {isReimbursable ? '待报销 ✓' : '报销'}
                </PaperChip>
              )}

              {(isReimbursable || Boolean(voucher)) && (
                <PaperChip
                  variant={voucher ? 'brass' : 'default'}
                  selected={Boolean(voucher)}
                  leftIcon={<Paperclip className="size-3 stroke-2" />}
                  rightIcon={
                    voucher ? (
                      <CaretDown
                        className={cn('size-3 shrink-0 opacity-70 transition-transform', isVoucherTrayOpen && 'rotate-180')}
                        weight="bold"
                      />
                    ) : undefined
                  }
                  title={voucher ? voucher.name : '添加凭证附件'}
                  className="max-w-32 shrink-0"
                  onClick={() => {
                    if (voucher) {
                      onToggleVoucherTray();
                    } else {
                      fileInputRef.current?.click();
                    }
                  }}
                >
                  <span className="max-w-20 truncate">{voucher ? voucher.name || '已附凭证' : '凭证'}</span>
                </PaperChip>
              )}

              {(isAmortizationEnabled || Boolean(amortizeMonths)) && (
                <PaperChip
                  selected={Boolean(amortizeMonths)}
                  rightIcon={
                    <CaretDown
                      className={cn('size-3.5 shrink-0 opacity-70 transition-transform', isAmortizeTrayOpen && 'rotate-180')}
                      weight="bold"
                    />
                  }
                  className={cn('shrink-0', isAmortizeTrayOpen && !amortizeMonths && 'border-(--ink-tertiary)')}
                  onClick={onToggleAmortizeTray}
                >
                  <span className="shrink-0">{amortizeMonths ? `分期: ${amortizeMonths}期` : '分期'}</span>
                </PaperChip>
              )}
            </>
          )}

          {txType === 'income' && (
            <PaperChip
              variant="income"
              selected={Boolean(offsetTransactionId)}
              rightIcon={
                <CaretDown
                  className={cn('size-3.5 shrink-0 opacity-70 transition-transform', isOffsetTrayOpen && 'rotate-180')}
                  weight="bold"
                />
              }
              className={cn('max-w-36 shrink-0', isOffsetTrayOpen && !offsetTransactionId && 'border-(--ink-tertiary)')}
              onClick={onToggleOffsetTray}
            >
              <span className="max-w-26 truncate">
                {selectedOffsetTx
                  ? `抵扣 · ${selectedOffsetTx.note || categories.find((c) => c.id === selectedOffsetTx.categoryId)?.name || '支出'}`
                  : '抵扣支出'}
              </span>
            </PaperChip>
          )}
        </DotSeparated>

        <PluginSlot name="tx.modal.metaBar" context={modalContext} />
        </div>
        {overflowEdge.left && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-5 bg-linear-to-r from-(--paper-sheet) to-transparent"
          />
        )}
        {overflowEdge.right && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-linear-to-l from-(--paper-sheet) to-transparent"
          />
        )}
      </div>

      <input
        ref={fileInputRef}
        type="file"
        className="hidden"
        onChange={onFileChange}
        accept="image/*,.pdf"
      />

      {isVoucherTrayOpen && voucher && (
        <div className="flex items-center justify-between gap-2 border-t border-dashed border-(--rule-hairline)/60 pt-2 pb-1 font-mono text-xs">
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium text-(--ink-primary)">{voucher.name}</div>
            <div className="text-[10px] text-(--ink-tertiary)">{voucher.size}</div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <PaperButton variant="primary" size="xs" onClick={onOpenVoucherPreview}>
              查看
            </PaperButton>
            <PaperButton variant="secondary" size="xs" onClick={() => fileInputRef.current?.click()}>
              更换
            </PaperButton>
            <PaperButton variant="danger" size="xs" onClick={onRemoveVoucher}>
              移除
            </PaperButton>
          </div>
        </div>
      )}

      {isAcctTrayOpen && (
        <div className="picker-fade-enter border-t border-dashed border-(--rule-hairline)/60 pt-2 pb-0.5">
          {accounts.length === 0 ? (
            <div className="py-2 text-center font-mono text-[11px] text-(--ink-tertiary)">
              暂无可用账户
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              {accounts.map((a) => {
                const isCredit = a.type === 'credit';
                const isSelected = selectedAcctId === a.id;
                const formattedBal =
                  a.balance < 0 ? `-¥${centsToYuan(Math.abs(a.balance))}` : `¥${centsToYuan(a.balance)}`;
                let balanceToneClass = 'text-(--ink-tertiary)';
                if (a.balance > 0) {
                  balanceToneClass = 'text-(--color-income)';
                } else if (a.balance < 0) {
                  balanceToneClass = 'text-(--color-expense)';
                }
                return (
                  <PaperChip
                    key={a.id}
                    variant="tinted"
                    selected={isSelected}
                    leftIcon={
                      isCredit ? (
                        <CreditCard
                          className={cn(
                            'size-3 shrink-0',
                            isSelected ? 'text-(--color-accent)' : 'opacity-75'
                          )}
                        />
                      ) : (
                        <Wallet
                          className={cn(
                            'size-3 shrink-0',
                            isSelected ? 'text-(--color-accent)' : 'opacity-75'
                          )}
                        />
                      )
                    }
                    onClick={() => onSelectAccount(a.id)}
                    className="max-w-full"
                  >
                    <span className="max-w-24 truncate">{a.name}</span>
                    <span
                      className={cn(
                        'ml-1 font-mono text-[10px] font-medium tabular-nums',
                        balanceToneClass
                      )}
                    >
                      {formattedBal}
                    </span>
                    {a.includeInNetWorth === false && (
                      <span className="ml-1 text-[9px] opacity-65">不计</span>
                    )}
                  </PaperChip>
                );
              })}
            </div>
          )}
        </div>
      )}

      {txType === 'expense' && isAmortizeTrayOpen && (
        <AmortizeTrayPanel
          expr={expr}
          amortizeMonths={amortizeMonths}
          isCustomAmortize={isCustomAmortize}
          customAmortizeInput={customAmortizeInput}
          onSelectMonths={onSelectAmortizeMonths}
          onCustomAmortizeToggle={onCustomAmortizeToggle}
          onCustomAmortizeChange={onCustomAmortizeChange}
          onConfirmCustom={onCloseAmortizeTray}
        />
      )}

      {txType === 'income' && isOffsetTrayOpen && (
        <OffsetTrayPanel
          candidateExpenses={candidateExpenses}
          categories={categories}
          offsetTransactionId={offsetTransactionId}
          offsetSummaryMap={offsetSummaryMap}
          onSelectOffsetExpense={onSelectOffsetExpense}
          onClearOffsetExpense={onClearOffsetExpense}
        />
      )}

      <PluginSlot name="tx.modal.metaTray" context={modalContext} />

      {txType === 'loan' && loanRole === 'repayment' && matchingPendingLoans.length > 0 && (
        <div className="pt-1 font-mono text-[11px] text-(--ink-secondary)">
          <div className="flex items-center gap-1.5">
            <span className="shrink-0 whitespace-nowrap text-(--ink-tertiary)">关联借据:</span>
            <PaperSelect
              value={relatedLoanId}
              onChange={(e) => onChangeRelatedLoanId(e.target.value)}
              containerClassName="w-auto min-w-0 flex-1"
              className="py-1 text-xs"
            >
              <option value="none">无关联 (单笔独立借贷)</option>
              {matchingPendingLoans.map((l: Transaction) => (
                <option key={l.id} value={l.id}>
                  {l.date ? `${l.date.slice(5)} · ` : ''}
                  {l.note || l.loanParty || '借款'} · 余 ¥{centsToYuan(Math.max(0, l.amount - (l.repaidAmount || 0)))}
                </option>
              ))}
            </PaperSelect>
          </div>
        </div>
      )}
    </div>
  );
};
