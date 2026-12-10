import React, { useMemo, useState, useEffect, useRef } from 'react';
import {
  ScalesIcon as Scale,
  TrashIcon as Trash2,
  ArrowsLeftRightIcon as ArrowLeftRight,
  CaretRightIcon as CaretRight,
} from '@phosphor-icons/react';
import type { Account } from '../../types/account';
import { isCreditAccount } from '../../types/account';
import type { Transaction } from '../../types/transaction';
import type { Category } from '../../types/category';
import { centsToYuan } from '../../domain/finance/balanceCalculator';
import { isPlannedTransaction } from '../../domain/finance/plannedTransaction';
import { TransactionItem } from '../ledger/TransactionItem';
import { IconBadge } from '../ui/IconBadge';
import { toast } from '../../stores/useToastStore';
import { confirmAction } from '../../stores/useConfirmStore';
import { cn } from '../../utils/cn';
import { parseLocalDate, currentYearMonth, stepYearMonth } from '../../utils/date';
import { computeAccountMonthlyBalanceTrends } from '../../domain/finance/periodStats';
import { MonthlyTrendBar } from '../stats/MonthlyTrendBar';
import { PaperSwitch } from '../ui/PaperSwitch';
import { PaperButton } from '../ui/PaperButton';
import { SegToggle } from '../ui/SegToggle';

export interface AccountDetailSubPageProps {
  account: Account;
  transactions: Transaction[];
  categories: Category[];
  accounts: Account[];
  onEditAccount?: () => void;
  onOpenReconcile?: () => void;
  onOpenTransfer?: (account: Account) => void;
  onToggleIncludeInNetWorth?: (account: Account, nextValue: boolean) => Promise<void>;
  onToggleAutoRepay?: (account: Account, nextValue: boolean) => Promise<void>;
  onDeleteAccount?: (account: Account) => void;
  onSelectTransaction?: (tx: Transaction) => void;
}

export const AccountDetailSubPage: React.FC<AccountDetailSubPageProps> = ({
  account,
  transactions,
  categories,
  accounts,
  onEditAccount,
  onOpenReconcile,
  onOpenTransfer,
  onToggleIncludeInNetWorth,
  onToggleAutoRepay,
  onDeleteAccount,
  onSelectTransaction,
}) => {
  const isCredit = isCreditAccount(account);
  const iconName = account.icon || (isCredit ? 'credit-card' : 'wallet');
  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const acctMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const [flowScope, setFlowScope] = useState<'all' | 'month'>('all');

  const { offsetMap, expenseNoteMap } = useMemo(() => {
    const oMap = new Map<string, number>();
    const nMap = new Map<string, string>();
    for (const t of transactions) {
      if (t.type === 'expense') {
        nMap.set(t.id, t.note || catMap.get(t.categoryId)?.name || '支出');
      } else if (t.type === 'income' && t.offsetTransactionId) {
        oMap.set(t.offsetTransactionId, (oMap.get(t.offsetTransactionId) || 0) + t.amount);
      }
    }
    return { offsetMap: oMap, expenseNoteMap: nMap };
  }, [transactions, catMap]);

  const PAGE_SIZE = 20;
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const sentinelRef = useRef<HTMLDivElement>(null);

  const accountTxs = useMemo(() => {
    return transactions
      .filter((t) => t.accountId === account.id || t.toAccountId === account.id)
      .sort((a, b) => {
        const dateCmp = b.date.localeCompare(a.date);
        if (dateCmp !== 0) return dateCmp;
        const timeA = a.createdAt || `${a.date}T00:00:00.000Z`;
        const timeB = b.createdAt || `${b.date}T00:00:00.000Z`;
        const msA = new Date(timeA).getTime();
        const msB = new Date(timeB).getTime();
        if (!Number.isNaN(msA) && !Number.isNaN(msB) && msA !== msB) {
          return msB - msA;
        }
        const cmp = timeB.localeCompare(timeA);
        if (cmp !== 0) return cmp;
        return b.id.localeCompare(a.id);
      });
  }, [transactions, account.id]);

  const [trendOffset, setTrendOffset] = useState<number>(0);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
    setTrendOffset(0);
  }, [account.id]);

  const currentMonthKey = useMemo(() => currentYearMonth(), []);
  const trendTargetMonth = useMemo(
    () => stepYearMonth(currentMonthKey, trendOffset),
    [currentMonthKey, trendOffset]
  );

  const accountTrends = useMemo(() => {
    return computeAccountMonthlyBalanceTrends(account, transactions, trendTargetMonth, 6);
  }, [account, transactions, trendTargetMonth]);

  const handleStepTrendPrev = () => {
    setTrendOffset((prev) => prev - 1);
  };

  const handleStepTrendNext = () => {
    setTrendOffset((prev) => Math.min(0, prev + 1));
  };

  const handleSwipeTrendPrev = () => {
    setTrendOffset((prev) => prev - 6);
  };

  const handleSwipeTrendNext = () => {
    setTrendOffset((prev) => Math.min(0, prev + 6));
  };

  const canStepTrendNext = trendOffset < 0;

  const visibleTxs = useMemo(
    () => accountTxs.slice(0, visibleCount),
    [accountTxs, visibleCount]
  );

  const monthTotalCountMap = useMemo(() => {
    const counts = new Map<string, number>();
    for (const tx of accountTxs) {
      const ym = tx.date.slice(0, 7);
      counts.set(ym, (counts.get(ym) || 0) + 1);
    }
    return counts;
  }, [accountTxs]);

  const monthGroups = useMemo(() => {
    const groups: { monthKey: string; label: string; items: Transaction[] }[] = [];
    for (const tx of visibleTxs) {
      const monthKey = tx.date.slice(0, 7);
      const last = groups[groups.length - 1];
      if (last && last.monthKey === monthKey) {
        last.items.push(tx);
      } else {
        const parsed = parseLocalDate(`${monthKey}-01`);
        const label = parsed.isValid() ? `${parsed.year()}年${parsed.month() + 1}月` : monthKey;
        groups.push({ monthKey, label, items: [tx] });
      }
    }
    return groups;
  }, [visibleTxs]);

  const hasMore = visibleCount < accountTxs.length;

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        const [entry] = entries;
        if (entry.isIntersecting && hasMore) {
          setVisibleCount((prev) => Math.min(accountTxs.length, prev + PAGE_SIZE));
        }
      },
      { rootMargin: '300px' }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, accountTxs.length]);

  const { flowIn, flowOut, netFlow } = useMemo(() => {
    let totalIn = 0;
    let totalOut = 0;

    for (const t of accountTxs) {
      if (isPlannedTransaction(t)) continue;
      if (flowScope === 'month' && !t.date.startsWith(currentMonthKey)) continue;

      if (t.accountId === account.id) {
        if (t.type === 'expense') totalOut += t.amount;
        if (t.type === 'income') totalIn += t.amount;
        if (t.type === 'transfer') totalOut += t.amount;
        if (t.type === 'loan') {
          if (t.loanDirection === 'lend' && t.loanRole === 'origin') totalOut += t.amount;
          if (t.loanDirection === 'borrow' && t.loanRole === 'origin') totalIn += t.amount;
          if (t.loanDirection === 'lend' && t.loanRole === 'repayment') totalIn += t.amount;
          if (t.loanDirection === 'borrow' && t.loanRole === 'repayment') totalOut += t.amount;
        }
      } else if (t.toAccountId === account.id && t.type === 'transfer') {
        totalIn += t.amount;
      }
    }

    return {
      flowIn: totalIn,
      flowOut: totalOut,
      netFlow: totalIn - totalOut,
    };
  }, [accountTxs, account.id, flowScope, currentMonthKey]);

  const handleDeleteClick = async () => {
    if (accounts.length <= 1) {
      toast.error('系统至少需保留一个资金账户');
      return;
    }
    const hasTxs = accountTxs.length > 0;
    const msg = hasTxs
      ? `该账户下已有 ${accountTxs.length} 条交易流水，删除账户将同时清除关联流水，是否确认删除？`
      : `确认删除账户「${account.name}」吗？`;
    const confirmed = await confirmAction({
      title: '删除账户',
      message: msg,
      confirmText: '确认删除',
      isDestructive: true,
    });
    if (confirmed) {
      onDeleteAccount?.(account);
    }
  };

  const isNetPositive = netFlow >= 0;
  const isIncludedInNetWorth = account.includeInNetWorth !== false;
  const isNegative = account.balance < 0;

  const handleToggleNetWorth = async () => {
    if (!onToggleIncludeInNetWorth) return;
    try {
      await onToggleIncludeInNetWorth(account, !isIncludedInNetWorth);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '更新设置失败');
    }
  };

  const handleToggleAutoRepay = async () => {
    if (!onToggleAutoRepay) return;
    const nextValue = !account.autoRepay;
    if (
      nextValue &&
      (!account.billingDay || !account.repaymentDay || !account.repaymentAccountId)
    ) {
      toast.error('开启自动还款需先设置出账日、还款日和关联还款账户');
      return;
    }
    try {
      await onToggleAutoRepay(account, nextValue);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '更新设置失败');
    }
  };

  const linkedRepaymentAccount = account.repaymentAccountId
    ? acctMap.get(account.repaymentAccountId)
    : undefined;
  const canEnableAutoRepay = Boolean(
    account.billingDay && account.repaymentDay && account.repaymentAccountId
  );

  let balanceLabel = '当前余额';
  if (isCredit && isNegative) {
    balanceLabel = '当前欠款';
  }

  const creditUsedCents = isCredit && account.balance < 0 ? Math.abs(account.balance) : 0;
  const creditLimit = account.creditLimit ?? 0;
  const creditOverLimitCents =
    isCredit && creditLimit > 0 ? Math.max(0, creditUsedCents - creditLimit) : 0;
  const creditUtilPercent =
    isCredit && creditLimit > 0 ? Math.round((creditUsedCents / creditLimit) * 100) : 0;
  const flowPrefix = flowScope === 'month' ? '本月' : '累计';

  const renderSettingInfoRow = (label: string, valueText: string, isUnset = false) => {
    if (!onEditAccount) {
      return (
        <div className="flex h-11 items-center justify-between">
          <span className="text-(--ink-tertiary)">{label}</span>
          <span className={cn('font-medium', isUnset ? 'text-(--ink-tertiary)' : 'text-(--ink-primary)')}>
            {valueText}
          </span>
        </div>
      );
    }
    return (
      <div className="flex h-11 items-center">
        <PaperButton
          type="button"
          variant="ghost"
          size="flush"
          fullWidth
          onClick={onEditAccount}
          className="-mx-1.5 h-9 w-[calc(100%+0.75rem)] justify-between rounded-(--radius-xs) px-1.5 font-mono text-xs font-normal hover:bg-(--paper-hover)/60"
        >
          <span className="text-(--ink-tertiary)">{label}</span>
          <span className="flex items-center gap-1">
            <span className={cn('font-medium', isUnset ? 'text-(--ink-tertiary)' : 'text-(--ink-primary)')}>
              {valueText}
            </span>
            <CaretRight className="size-3 shrink-0 text-(--ink-faint)" />
          </span>
        </PaperButton>
      </div>
    );
  };

  return (
    <div className="w-full px-4 pt-1 pb-6">
      <div className="mb-4 rounded-(--radius-md) border border-(--rule-hairline) bg-(--paper-sheet) p-4 shadow-xs">
        <div className="mb-3 flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <IconBadge
              icon={iconName}
              tone={isCredit && isNegative ? 'expense' : 'income'}
              size="md"
            />
            <div className="flex min-w-0 items-center gap-2 font-mono text-[11px] text-(--ink-tertiary)">
              <span className="shrink-0">{isCredit ? '信用账户' : '储蓄账户'}</span>
              {account.note && (
                <span className="truncate text-(--ink-faint)">{account.note}</span>
              )}
            </div>
          </div>
          <SegToggle
            options={[
              { value: 'all', label: '累计' },
              { value: 'month', label: '本月' },
            ]}
            value={flowScope}
            onChange={(val) => setFlowScope(val as 'all' | 'month')}
            size="xs"
            fullWidth={false}
          />
        </div>

        <div className="mb-3.5">
          <div className="mb-0.5 font-mono text-[10px] font-semibold tracking-wider text-(--ink-tertiary) uppercase">
            {balanceLabel}
          </div>
          <div
            className={cn(
              'font-mono text-3xl font-bold tracking-tight tabular-nums',
              isNegative ? 'text-(--color-expense)' : 'text-(--ink-primary)'
            )}
          >
            {isNegative ? `-¥${centsToYuan(Math.abs(account.balance))}` : `¥${centsToYuan(account.balance)}`}
          </div>
          {isCredit && creditLimit > 0 && (
            <div className="mt-2 space-y-1">
              <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-(--ink-tertiary) tabular-nums">
                <div className="flex min-w-0 flex-wrap items-center gap-x-2.5">
                  <span>额度 ¥{centsToYuan(creditLimit)}</span>
                  <span>剩余可用 ¥{centsToYuan(Math.max(0, creditLimit + account.balance))}</span>
                </div>
                {creditOverLimitCents > 0 ? (
                  <span className="shrink-0 font-semibold text-(--color-expense)">
                    超额 ¥{centsToYuan(creditOverLimitCents)}
                  </span>
                ) : (
                  <span className="shrink-0 text-[10px] text-(--ink-faint)">
                    已用 {creditUtilPercent}%
                  </span>
                )}
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-(--paper-sunken)">
                <div
                  className={cn(
                    'h-full rounded-full transition-all duration-300',
                    creditOverLimitCents > 0 || creditUtilPercent >= 80
                      ? 'bg-(--color-expense)'
                      : 'bg-(--color-accent)'
                  )}
                  style={{ width: `${Math.min(100, creditUtilPercent)}%` }}
                />
              </div>
            </div>
          )}
        </div>

        <div className="mb-3.5 grid grid-cols-3 border-y border-dashed border-(--rule-hairline) py-3 text-center">
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] font-semibold tracking-wider text-(--ink-tertiary) uppercase">
              {flowPrefix}流入
            </span>
            <span className="font-mono text-[13px] font-bold text-(--color-income) tabular-nums">+¥{centsToYuan(flowIn)}</span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] font-semibold tracking-wider text-(--ink-tertiary) uppercase">
              {flowPrefix}流出
            </span>
            <span className="font-mono text-[13px] font-bold text-(--color-expense) tabular-nums">-¥{centsToYuan(flowOut)}</span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[10px] font-semibold tracking-wider text-(--ink-tertiary) uppercase">
              净变动
            </span>
            <span className={cn('font-mono text-[13px] font-bold tabular-nums', isNetPositive ? 'text-(--color-income)' : 'text-(--color-expense)')}>
              {isNetPositive ? `+¥${centsToYuan(netFlow)}` : `-¥${centsToYuan(Math.abs(netFlow))}`}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {onOpenTransfer && accounts.length >= 2 && (
            <PaperButton
              variant="primary"
              size="sm"
              fullWidth
              leftIcon={<ArrowLeftRight className="size-3.5" />}
              onClick={() => onOpenTransfer(account)}
            >
              {isCredit ? '账户还款' : '资金划转'}
            </PaperButton>
          )}

          {onOpenReconcile && (
            <PaperButton
              variant="sunken"
              size="sm"
              fullWidth
              leftIcon={<Scale className="size-4" />}
              onClick={onOpenReconcile}
            >
              平账校准
            </PaperButton>
          )}
        </div>
      </div>

      <div className="mb-4 rounded-(--radius-md) border border-(--rule-hairline) bg-(--paper-sheet) p-4 font-mono text-xs">
        <div className="mb-2 text-[10px] font-semibold tracking-wider text-(--ink-tertiary) uppercase">
          账户设置
        </div>
        <div className="divide-y divide-(--rule-hairline)">
          {isCredit && (
            <>
              {renderSettingInfoRow(
                '每月出账日',
                account.billingDay ? `每月 ${account.billingDay} 日` : '未设置',
                !account.billingDay
              )}
              {renderSettingInfoRow(
                '每月还款日',
                account.repaymentDay ? `每月 ${account.repaymentDay} 日` : '未设置',
                !account.repaymentDay
              )}
              {renderSettingInfoRow(
                '关联还款账户',
                linkedRepaymentAccount ? linkedRepaymentAccount.name : '未关联',
                !linkedRepaymentAccount
              )}
              <div className="flex h-11 items-center justify-between">
                <span className="text-(--ink-tertiary)">自动还款</span>
                {onToggleAutoRepay ? (
                  <div className="flex items-center gap-2">
                    {!account.autoRepay && !canEnableAutoRepay && (
                      onEditAccount ? (
                        <PaperButton
                          type="button"
                          variant="secondary"
                          size="xs"
                          onClick={onEditAccount}
                        >
                          去设置
                        </PaperButton>
                      ) : (
                        <span className="text-[10px] text-(--ink-faint)">需先完善账单设置</span>
                      )
                    )}
                    <PaperSwitch
                      checked={Boolean(account.autoRepay)}
                      disabled={!account.autoRepay && !canEnableAutoRepay}
                      onChange={handleToggleAutoRepay}
                      aria-label="自动还款"
                    />
                  </div>
                ) : (
                  <span
                    className={cn(
                      'font-medium',
                      account.autoRepay ? 'text-(--color-income)' : 'text-(--ink-tertiary)'
                    )}
                  >
                    {account.autoRepay ? '已开启' : '未开启'}
                  </span>
                )}
              </div>
            </>
          )}

          <div className="flex h-11 items-center justify-between">
            <span className="text-(--ink-tertiary)">计入净资产与统计</span>
            {onToggleIncludeInNetWorth ? (
              <PaperSwitch
                checked={isIncludedInNetWorth}
                onChange={handleToggleNetWorth}
                aria-label="计入净资产与统计"
              />
            ) : (
              <span
                className={cn(
                  'font-medium',
                  isIncludedInNetWorth ? 'text-(--color-income)' : 'text-(--ink-tertiary)'
                )}
              >
                {isIncludedInNetWorth ? '计入' : '不计入'}
              </span>
            )}
          </div>
        </div>
      </div>

      <MonthlyTrendBar
        title={isCredit ? '月度欠款走势' : '月度资产走势'}
        trends={accountTrends}
        barColor={isCredit ? 'var(--color-expense)' : 'var(--color-income)'}
        onStepPrev={handleStepTrendPrev}
        onStepNext={handleStepTrendNext}
        onSwipePrev={handleSwipeTrendPrev}
        onSwipeNext={handleSwipeTrendNext}
        onResetLatest={canStepTrendNext ? () => setTrendOffset(0) : undefined}
        canStepNext={canStepTrendNext}
        className="mb-4"
      />

      <div className="mb-4 space-y-2">
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-semibold text-(--ink-secondary)">账户流水</span>
          <span className="font-mono text-[11px] text-(--ink-tertiary)">共 {accountTxs.length} 笔</span>
        </div>

        <div className="overflow-hidden rounded-(--radius-md) border border-(--rule-hairline) bg-(--paper-sheet)">
          {accountTxs.length === 0 ? (
            <div className="py-8 text-center text-xs text-(--ink-tertiary)">
              此账户暂无收支明细
            </div>
          ) : (
            monthGroups.map((group, groupIdx) => (
              <div key={group.monthKey}>
                <div
                  className={cn(
                    'flex items-center justify-between border-b border-dashed border-(--rule-hairline) bg-(--paper-sunken)/45 px-3.5 py-1.5 font-mono text-[11px] text-(--ink-tertiary) select-none',
                    groupIdx > 0 && 'border-t'
                  )}
                >
                  <span className="font-semibold text-(--ink-secondary)">{group.label}</span>
                  <span>{monthTotalCountMap.get(group.monthKey) || group.items.length} 笔</span>
                </div>
                {group.items.map((tx, idx) => (
                  <TransactionItem
                    key={tx.id}
                    transaction={tx}
                    category={catMap.get(tx.categoryId)}
                    account={acctMap.get(tx.accountId)}
                    toAccount={tx.toAccountId ? acctMap.get(tx.toAccountId) : undefined}
                    viewingAccountId={account.id}
                    isLastInGroup={idx === group.items.length - 1}
                    showDate
                    hideAccountName
                    offsetAmount={offsetMap.get(tx.id)}
                    offsetTargetNote={tx.offsetTransactionId ? expenseNoteMap.get(tx.offsetTransactionId) : undefined}
                    onClick={() => onSelectTransaction?.(tx)}
                  />
                ))}
              </div>
            ))
          )}
        </div>

        {accountTxs.length > 0 && (
          <div ref={sentinelRef} className="flex h-6 items-center justify-center pt-1">
            {hasMore ? (
              <span className="text-[11px] text-(--ink-faint) opacity-70">
                正在加载更多流水...
              </span>
            ) : (
              <span className="font-mono text-[10px] tracking-wider text-(--ink-tertiary)/50">
                已加载全部 {accountTxs.length} 笔流水
              </span>
            )}
          </div>
        )}
      </div>

      {onDeleteAccount && (
        <div className="flex justify-center pt-2 pb-6">
          <PaperButton
            type="button"
            variant="danger-ghost"
            size="sm"
            leftIcon={<Trash2 className="stroke-1.8 size-3.5" />}
            onClick={handleDeleteClick}
          >
            删除此账户
          </PaperButton>
        </div>
      )}
    </div>
  );
};

export default AccountDetailSubPage;
