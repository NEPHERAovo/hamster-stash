import React, { useState, useMemo } from 'react';
import {
  ReceiptIcon as ReceiptText,
  CreditCardIcon as CreditCard,
  ArrowUpRightIcon as ArrowUpRight,
  ArrowDownLeftIcon as ArrowDownLeft,
  PaperclipIcon as Paperclip,
  CaretRightIcon as CaretRight,
} from '@phosphor-icons/react';
import type { Transaction } from '../../types/transaction';
import type { ActiveInstallment } from '../../domain/finance/amortization';
import { centsToYuan } from '../../domain/finance/balanceCalculator';
import { useLedgerStore } from '../../stores/useLedgerStore';
import { useAccountStore } from '../../stores/useAccountStore';
import { usePreferenceStore } from '../../stores/usePreferenceStore';
import { confirmAction } from '../../stores/useConfirmStore';
import { toast } from '../../stores/useToastStore';
import { PaperModal } from '../ui/PaperModal';
import { PaperCard } from '../ui/PaperCard';
import { PaperButton } from '../ui/PaperButton';
import { PaperEmptyState } from '../ui/PaperEmptyState';
import { SegToggle } from '../ui/SegToggle';
import { cn } from '../../utils/cn';

export interface LoanChainModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectTransaction?: (tx: Transaction) => void;
}

interface HubItem {
  id: string;
  kind: 'loan' | 'reimb' | 'installment';
  title: string;
  metaItems: string[];
  hasVoucher?: boolean;
  amount: number;
  isExpenseOrDebt: boolean;
  statusLabel: string;
  isExcludedFromNetWorth?: boolean;
  transaction: Transaction;
  installment?: ActiveInstallment;
}

export const LoanChainModal: React.FC<LoanChainModalProps> = ({
  isOpen,
  onClose,
  onSelectTransaction,
}) => {
  const settlementSummary = useLedgerStore((s) => s.settlementSummary);
  const settleLoanOrigin = useLedgerStore((s) => s.settleLoanOrigin);
  const settleReimbursement = useLedgerStore((s) => s.settleReimbursement);
  const accounts = useAccountStore((s) => s.accounts);
  const isReimbursementEnabled = usePreferenceStore((s) => s.isReimbursementEnabled);

  const [filterKind, setFilterKind] = useState<'all' | 'loan' | 'reimb' | 'installment'>('all');
  const [settlingId, setSettlingId] = useState<string | null>(null);

  const showReimbTab =
    isReimbursementEnabled || settlementSummary.pendingReimbursements.length > 0;
  const effectiveFilterKind = !showReimbTab && filterKind === 'reimb' ? 'all' : filterKind;

  const loanCount = settlementSummary.pendingLoans.length;
  const reimbCount = settlementSummary.pendingReimbursements.length;
  const installmentCount = (settlementSummary.pendingInstallments || []).length;
  const totalCount = loanCount + reimbCount + installmentCount;

  const filterOptions = useMemo(() => {
    const opts: { value: string; label: string; count?: number }[] = [
      { value: 'all', label: '全部', count: totalCount > 0 ? totalCount : undefined },
      { value: 'loan', label: '借贷', count: loanCount > 0 ? loanCount : undefined },
    ];
    if (showReimbTab) {
      opts.push({ value: 'reimb', label: '报销', count: reimbCount > 0 ? reimbCount : undefined });
    }
    opts.push({
      value: 'installment',
      label: '分期',
      count: installmentCount > 0 ? installmentCount : undefined,
    });
    return opts;
  }, [showReimbTab, totalCount, loanCount, reimbCount, installmentCount]);

  const allItems = useMemo(() => {
    const excludedSet = new Set(settlementSummary.excludedTransactionIds || []);
    const list: HubItem[] = [];

    for (const l of settlementSummary.pendingLoans) {
      const isLend = l.loanDirection === 'lend';
      const repaid = l.repaidAmount || 0;
      const rem = l.amount - repaid;
      const percent = l.amount > 0 ? Math.round((repaid / l.amount) * 100) : 0;
      let statusLabel = isLend ? '待收回' : '待偿还';
      if (repaid > 0) {
        statusLabel = `已还 ${percent}%`;
      }
      let title = isLend ? '借出本金' : '借入借款';
      if (l.loanParty) {
        title = isLend ? `借给 ${l.loanParty}` : `向 ${l.loanParty} 借入`;
      }
      const metaItems: string[] = [];
      if (l.note) metaItems.push(l.note);
      metaItems.push(`本金 ¥${centsToYuan(l.amount)}`);
      if (repaid > 0) metaItems.push(`已还 ¥${centsToYuan(repaid)}`);
      metaItems.push(l.date);

      list.push({
        id: l.id,
        kind: 'loan',
        title,
        metaItems,
        amount: rem,
        isExpenseOrDebt: !isLend,
        statusLabel,
        isExcludedFromNetWorth: excludedSet.has(l.id),
        transaction: l,
      });
    }

    for (const r of settlementSummary.pendingReimbursements) {
      const metaItems: string[] = [r.date];
      if (r.reimburseTarget) metaItems.push(`报销给 ${r.reimburseTarget}`);
      list.push({
        id: r.id,
        kind: 'reimb',
        title: r.note || '公费垫付',
        metaItems,
        hasVoucher: Boolean(r.voucher),
        amount: r.amount,
        isExpenseOrDebt: false,
        statusLabel: '待报销',
        isExcludedFromNetWorth: excludedSet.has(r.id),
        transaction: r,
      });
    }

    for (const inst of settlementSummary.pendingInstallments || []) {
      list.push({
        id: inst.transaction.id,
        kind: 'installment',
        title: inst.transaction.note || '分期消费',
        metaItems: [
          `剩余 ${inst.remainingMonths}/${inst.months} 期`,
          `月供约 ¥${centsToYuan(inst.monthlyAmount)}`,
          `总额 ¥${centsToYuan(inst.totalAmount)}`,
        ],
        amount: inst.remainingDebt,
        isExpenseOrDebt: true,
        statusLabel: '分期待还',
        isExcludedFromNetWorth: excludedSet.has(inst.transaction.id),
        transaction: inst.transaction,
        installment: inst,
      });
    }

    return list;
  }, [settlementSummary]);

  const filteredItems = useMemo(() => {
    if (effectiveFilterKind === 'all') return allItems;
    return allItems.filter((i) => i.kind === effectiveFilterKind);
  }, [allItems, effectiveFilterKind]);

  const tabTotals = useMemo(() => {
    let receivable = 0;
    let payable = 0;
    let excludedCount = 0;
    for (const item of filteredItems) {
      if (item.isExcludedFromNetWorth) {
        excludedCount += 1;
        continue;
      }
      if (item.isExpenseOrDebt) {
        payable += item.amount;
      } else {
        receivable += item.amount;
      }
    }
    return { receivable, payable, excludedCount };
  }, [filteredItems]);

  const handleQuickSettle = async (entry: HubItem) => {
    if (settlingId) return;
    const activeAccounts = accounts.filter((a) => !a.isArchived);
    const targetAccount =
      activeAccounts.find((a) => a.id === entry.transaction.accountId) || activeAccounts[0];
    if (!targetAccount) {
      toast.error('请先创建可用资金账户');
      return;
    }

    const isLoan = entry.kind === 'loan';
    const actionLabel = isLoan ? '结清' : '已报销';
    const confirmed = await confirmAction({
      title: isLoan ? '确认结清借贷' : '确认完成报销',
      message: `将「${entry.title}」（¥${centsToYuan(entry.amount)}）记入「${targetAccount.name}」并标记为${actionLabel}？`,
      confirmText: `确认${actionLabel}`,
    });
    if (!confirmed) return;

    setSettlingId(entry.id);
    try {
      if (isLoan) {
        await settleLoanOrigin(entry.transaction.id, targetAccount.id);
      } else {
        await settleReimbursement(entry.transaction.id, targetAccount.id);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '结算失败');
    } finally {
      setSettlingId(null);
    }
  };

  const getEmptyTitle = () => {
    if (effectiveFilterKind === 'loan') return '暂无未结借贷记录';
    if (effectiveFilterKind === 'reimb') return '暂无待报销记录';
    if (effectiveFilterKind === 'installment') return '暂无待还分期记录';
    return '暂无待结算记录';
  };

  const renderEntryIcon = (entry: HubItem) => {
    if (entry.kind === 'installment') {
      return <CreditCard className="size-4" />;
    }
    if (entry.kind === 'reimb') {
      return <ReceiptText className="size-4" />;
    }
    if (entry.isExpenseOrDebt) {
      return <ArrowDownLeft className="size-4" />;
    }
    return <ArrowUpRight className="size-4" />;
  };

  return (
    <PaperModal
      isOpen={isOpen}
      onClose={onClose}
      title="待结算"
    >
      <div className="space-y-3.5 p-4 select-none">
        <SegToggle
          options={filterOptions}
          value={effectiveFilterKind}
          onChange={(val) => setFilterKind(val as typeof filterKind)}
          size="sm"
          fullWidth
        />

        {filteredItems.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-(--radius-sm) bg-(--paper-sunken)/70 px-3 py-1.5 font-mono text-[11px] tabular-nums">
            <div className="flex items-center gap-3">
              <span className="text-(--ink-tertiary)">
                待收 <strong className="text-(--color-income)">¥{centsToYuan(tabTotals.receivable)}</strong>
              </span>
              <span className="text-(--ink-tertiary)">
                待还 <strong className="text-(--color-expense)">¥{centsToYuan(tabTotals.payable)}</strong>
              </span>
            </div>
            {tabTotals.excludedCount > 0 && (
              <span className="text-[10px] text-(--ink-faint)">
                另含 {tabTotals.excludedCount} 项不计净资产
              </span>
            )}
          </div>
        )}

        {filteredItems.length === 0 ? (
          <PaperEmptyState
            title={getEmptyTitle()}
            variant="dashed"
          />
        ) : (
          <div className="space-y-2.5">
            {filteredItems.map((entry) => {
              const canQuickSettle = entry.kind === 'loan' || entry.kind === 'reimb';
              return (
                <PaperCard
                  key={entry.id}
                  rounded="sm"
                  padding="sm"
                  className="space-y-2 shadow-xs select-none"
                >
                  <div
                    className={cn(
                      'flex items-center justify-between gap-2.5',
                      onSelectTransaction && 'cursor-pointer'
                    )}
                    onClick={
                      onSelectTransaction
                        ? () => {
                            onClose();
                            onSelectTransaction(entry.transaction);
                          }
                        : undefined
                    }
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <div
                        className={cn(
                          'flex size-8 shrink-0 items-center justify-center rounded-(--badge-radius) bg-(--paper-sunken)',
                          entry.isExpenseOrDebt ? 'text-(--color-expense)' : 'text-(--color-income)'
                        )}
                      >
                        {renderEntryIcon(entry)}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-bold text-(--ink-primary)">
                            {entry.title}
                          </span>
                          <span
                            className={cn(
                              'shrink-0 rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold',
                              entry.isExpenseOrDebt
                                ? 'bg-(--color-expense-bg) text-(--color-expense)'
                                : 'bg-(--color-income-bg) text-(--color-income)'
                            )}
                          >
                            {entry.statusLabel}
                          </span>
                          {entry.isExcludedFromNetWorth && (
                            <span className="real-stamp shrink-0 px-1 py-0.5 text-[9px] text-(--ink-tertiary)">
                              不计净资产
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[11px] text-(--ink-tertiary) tabular-nums">
                          {entry.metaItems.map((meta, idx) => (
                            <span key={`${entry.id}-meta-${idx}`}>{meta}</span>
                          ))}
                          {entry.hasVoucher && (
                            <span className="inline-flex shrink-0 items-center gap-0.5 text-(--ink-secondary)">
                              <Paperclip className="size-3 shrink-0" />
                              <span>凭证已附</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1 text-right">
                      <div>
                        <div
                          className={cn(
                            'font-mono text-xs font-bold tabular-nums',
                            entry.isExpenseOrDebt ? 'text-(--color-expense)' : 'text-(--color-income)'
                          )}
                        >
                          {entry.isExpenseOrDebt ? `-¥${centsToYuan(entry.amount)}` : `+¥${centsToYuan(entry.amount)}`}
                        </div>
                        <div className="font-mono text-[10px] text-(--ink-faint)">
                          {entry.isExpenseOrDebt ? '待还欠款' : '待收资产'}
                        </div>
                      </div>
                      {onSelectTransaction && (
                        <CaretRight className="size-3.5 shrink-0 text-(--ink-faint)" />
                      )}
                    </div>
                  </div>

                  {canQuickSettle && (
                    <div className="flex items-center justify-end gap-1.5 border-t border-dashed border-(--rule-hairline)/60 pt-2">
                      <PaperButton
                        size="xs"
                        variant={entry.isExpenseOrDebt ? 'secondary' : 'income'}
                        loading={settlingId === entry.id}
                        disabled={Boolean(settlingId)}
                        onClick={() => {
                          void handleQuickSettle(entry);
                        }}
                      >
                        {entry.kind === 'loan' ? '结清' : '已报销'}
                      </PaperButton>
                    </div>
                  )}
                </PaperCard>
              );
            })}
          </div>
        )}
      </div>
    </PaperModal>
  );
};

export default LoanChainModal;
