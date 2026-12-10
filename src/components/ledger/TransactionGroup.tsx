import React, { useState, useEffect, useMemo, useRef } from 'react';
import { MagnifyingGlassIcon as Search } from '@phosphor-icons/react';
import type { Transaction } from '../../types/transaction';
import type { Category } from '../../types/category';
import type { Account } from '../../types/account';
import { PaperTransactionGroup } from './PaperTransactionGroup';
import { ModernTransactionGroup } from './ModernTransactionGroup';
import { SegToggle } from '../ui/SegToggle';
import { PaperButton } from '../ui/PaperButton';
import { PaperInput } from '../ui/PaperInput';
import { PaperEmptyState } from '../ui/PaperEmptyState';
import { centsToYuan } from '../../domain/finance/balanceCalculator';
import { fuzzyMatchTransaction } from '../../utils/fuzzySearch';
import { useLedgerStore } from '../../stores/useLedgerStore';
import { useThemeStore } from '../../stores/useThemeStore';
import { usePreferenceStore } from '../../stores/usePreferenceStore';
import { cn } from '../../utils/cn';

export interface TransactionGroupProps {
  transactions: Transaction[];
  searchTransactions?: Transaction[];
  categories: Category[];
  accounts: Account[];
  onSelectTransaction?: (tx: Transaction) => void;
  onSearchStateChange?: (searching: boolean) => void;
  onFilteredCountChange?: (count: number) => void;
  pageSize?: number;
  freshTxId?: string | null;
  onClearFreshTx?: () => void;
  contained?: boolean;
  isLoading?: boolean;
  showFullDate?: boolean;
  periodKey?: string;
  periodDirection?: 'prev' | 'next' | null;
}

export const TransactionGroup: React.FC<TransactionGroupProps> = ({
  transactions,
  searchTransactions,
  categories,
  accounts,
  onSelectTransaction,
  onSearchStateChange,
  onFilteredCountChange,
  pageSize = 15,
  freshTxId: externalFreshTxId,
  onClearFreshTx,
  contained = false,
  isLoading,
  showFullDate = false,
  periodKey,
  periodDirection = null,
}) => {
  const isInitialLoaded = useLedgerStore((s) => s.isInitialLoaded);
  const effectiveLoading = isLoading !== undefined ? isLoading : !isInitialLoaded;
  const uiStyle = useThemeStore((s) => s.uiStyle);
  const majorThresholdYuan = usePreferenceStore((s) => s.majorThresholdYuan);
  const isReimbursementEnabled = usePreferenceStore((s) => s.isReimbursementEnabled);
  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const acctMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  const storeTransactions = useLedgerStore((s) => s.transactions);
  const dataSource = storeTransactions.length > 0 ? storeTransactions : transactions;

  const { offsetMap, expenseNoteMap } = useMemo(() => {
    const oMap = new Map<string, number>();
    const nMap = new Map<string, string>();
    for (const t of dataSource) {
      if (t.type === 'expense') {
        nMap.set(t.id, t.note || catMap.get(t.categoryId)?.name || '支出');
      } else if (t.type === 'income' && t.offsetTransactionId) {
        oMap.set(t.offsetTransactionId, (oMap.get(t.offsetTransactionId) || 0) + t.amount);
      }
    }
    return { offsetMap: oMap, expenseNoteMap: nMap };
  }, [dataSource, catMap]);

  const [filter, setFilter] = useState<'all' | 'reimbursable' | 'major'>('all');
  const [filterAnimState, setFilterAnimState] = useState<{ periodKey: string | undefined; active: boolean }>({
    periodKey,
    active: false,
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [dismissedFreshId, setDismissedFreshId] = useState<string | null>(null);
  if (!externalFreshTxId && dismissedFreshId !== null) {
    setDismissedFreshId(null);
  }
  const sentinelRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const isSearching = searchQuery.trim().length > 0;
  const isSearchExpanded = isSearchFocused || isSearching;

  useEffect(() => {
    onSearchStateChange?.(isSearching && Boolean(searchTransactions));
  }, [isSearching, searchTransactions, onSearchStateChange]);
  const scopeKey = `${periodKey ?? ''}:${isSearching ? 'search' : 'list'}:${filter}:${searchQuery.trim()}`;
  const [pagination, setPagination] = useState<{ key: string; count: number }>({
    key: scopeKey,
    count: pageSize,
  });
  const visibleGroupCount = pagination.key === scopeKey ? pagination.count : pageSize;

  const activeFreshId =
    externalFreshTxId && externalFreshTxId !== dismissedFreshId ? externalFreshTxId : null;

  useEffect(() => {
    if (!activeFreshId) return;
    const timer = window.setTimeout(() => {
      setDismissedFreshId(activeFreshId);
      onClearFreshTx?.();
    }, 2600);
    return () => window.clearTimeout(timer);
  }, [activeFreshId, onClearFreshTx]);

  const effectiveFilter = !isReimbursementEnabled && filter === 'reimbursable' ? 'all' : filter;

  const filterOptions = useMemo(() => {
    if (!isReimbursementEnabled) {
      return [
        { value: 'all', label: '全部' },
        { value: 'major', label: '大额' },
      ];
    }
    return [
      { value: 'all', label: '全部' },
      { value: 'reimbursable', label: '待报销' },
      { value: 'major', label: '大额' },
    ];
  }, [isReimbursementEnabled]);

  const filteredTransactions = useMemo(() => {
    const trimmedQuery = searchQuery.trim();
    let list = trimmedQuery && searchTransactions ? searchTransactions : transactions;
    if (effectiveFilter === 'reimbursable') {
      list = list.filter((t) => t.isReimbursable);
    } else if (effectiveFilter === 'major') {
      const majorThresholdCents = Math.round(majorThresholdYuan * 100);
      list = list.filter((t) => t.amount >= majorThresholdCents);
    }

    if (trimmedQuery) {
      list = list.filter((t) => fuzzyMatchTransaction(t, trimmedQuery, catMap, acctMap));
    }

    return list;
  }, [transactions, searchTransactions, effectiveFilter, searchQuery, catMap, acctMap, majorThresholdYuan]);

  useEffect(() => {
    onFilteredCountChange?.(filteredTransactions.length);
  }, [filteredTransactions.length, onFilteredCountChange]);

  const filteredSummary = useMemo(() => {
    let expenseCents = 0;
    let incomeCents = 0;
    for (const t of filteredTransactions) {
      if (t.type === 'expense') {
        const offset = offsetMap.get(t.id) || 0;
        expenseCents += Math.max(0, t.amount - offset);
      } else if (t.type === 'income' && !t.offsetTransactionId) {
        incomeCents += t.amount;
      }
    }
    return { expenseCents, incomeCents };
  }, [filteredTransactions, offsetMap]);

  const groups = useMemo(() => {
    const acc: Record<string, Transaction[]> = {};
    for (const tx of filteredTransactions) {
      const dateKey = typeof tx.date === 'string' && tx.date ? tx.date : 'unknown';
      if (!acc[dateKey]) acc[dateKey] = [];
      acc[dateKey].push(tx);
    }
    for (const dateKey of Object.keys(acc)) {
      acc[dateKey].sort((a, b) => {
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
    }
    return acc;
  }, [filteredTransactions]);

  const sortedDates = useMemo(() => {
    return Object.keys(groups).sort((a, b) => b.localeCompare(a));
  }, [groups]);

  const visibleDates = useMemo(() => {
    return sortedDates.slice(0, visibleGroupCount);
  }, [sortedDates, visibleGroupCount]);

  const prevCountRef = useRef(filteredTransactions.length);
  const wasEmpty = prevCountRef.current === 0;
  const isEmpty = filteredTransactions.length === 0;
  const shouldAnimateEmpty = !wasEmpty && isEmpty;

  useEffect(() => {
    prevCountRef.current = filteredTransactions.length;
  });

  const hasMore = visibleGroupCount < sortedDates.length;

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        const [entry] = entries;
        if (entry.isIntersecting && hasMore) {
          setPagination((prev) => {
            const base = prev.key === scopeKey ? prev.count : pageSize;
            return { key: scopeKey, count: Math.min(sortedDates.length, base + pageSize) };
          });
        }
      },
      { rootMargin: '350px' }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, sortedDates.length, pageSize, scopeKey]);

  const renderEmptyOrLoading = () => {
    if (effectiveLoading) {
      return (
        <div
          className={cn(
            contained ? 'mx-0' : 'mx-4',
            'my-2 animate-pulse overflow-hidden rounded-(--radius-sm) border border-(--rule-hairline) bg-(--paper-sheet) shadow-[0_1px_2px_rgba(0,0,0,0.02)] select-none dark:shadow-[0_1px_4px_rgba(0,0,0,0.12)]'
          )}
        >
          <div className="flex items-center justify-between border-b border-dashed border-(--rule-hairline) bg-(--paper-sunken)/30 px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <div className="h-4 w-7 rounded-xs bg-(--paper-sunken)" />
              <div className="h-3 w-10 rounded-xs bg-(--paper-sunken)/70" />
              <div className="h-3 w-8 rounded-xs bg-(--paper-sunken)/50" />
            </div>
            <div className="h-3.5 w-14 rounded-xs bg-(--paper-sunken)" />
          </div>

          <div className="divide-y divide-dashed divide-(--rule-hairline)/60">
            {[1, 2, 3].map((i) => (
              <div key={i} className="flex items-center justify-between px-3.5 py-2.5">
                <div className="flex items-center gap-2.5">
                  <div className="size-6.5 rounded-xs bg-(--paper-sunken)" />
                  <div className="space-y-1.5">
                    <div className={cn('h-3.5 rounded-xs bg-(--paper-sunken)', i === 2 ? 'w-24' : 'w-18')} />
                    <div className="h-2.5 w-28 rounded-xs bg-(--paper-sunken)/60" />
                  </div>
                </div>
                <div className="h-4 w-14 rounded-xs bg-(--paper-sunken)" />
              </div>
            ))}
          </div>
        </div>
      );
    }

    let emptyTitle = '暂无流水记录';
    if (isSearching) {
      emptyTitle = '未找到匹配的流水';
    } else if (effectiveFilter === 'reimbursable') {
      emptyTitle = '暂无待报销流水';
    } else if (effectiveFilter === 'major') {
      emptyTitle = `暂无 ≥ ¥${majorThresholdYuan} 的大额流水`;
    }

    const canResetFilter = isSearching || effectiveFilter !== 'all';

    return (
      <PaperEmptyState
        title={emptyTitle}
        variant="dashed"
        animate={shouldAnimateEmpty}
        className={contained ? 'mx-0' : 'mx-4'}
      >
        {canResetFilter && (
          <div className="mt-3">
            <PaperButton
              size="xs"
              variant="secondary"
              onClick={() => {
                setSearchQuery('');
                setFilter('all');
                setIsSearchFocused(false);
              }}
            >
              清空筛选
            </PaperButton>
          </div>
        )}
      </PaperEmptyState>
    );
  };

  const renderFilterSummaryBar = () => {
    if (!isSearching && effectiveFilter === 'all') return null;

    const parts: string[] = [];
    if (isSearching && searchTransactions) {
      parts.push(`全账本 ${filteredTransactions.length} 笔`);
    } else if (effectiveFilter === 'major') {
      parts.push(`大额 ≥¥${majorThresholdYuan} · ${filteredTransactions.length} 笔`);
    } else if (effectiveFilter === 'reimbursable') {
      parts.push(`待报销 ${filteredTransactions.length} 笔`);
    } else {
      parts.push(`匹配 ${filteredTransactions.length} 笔`);
    }
    if (filteredSummary.expenseCents > 0) {
      parts.push(`支 ¥${centsToYuan(filteredSummary.expenseCents)}`);
    }
    if (filteredSummary.incomeCents > 0) {
      parts.push(`收 ¥${centsToYuan(filteredSummary.incomeCents)}`);
    }

    return (
      <div
        className={cn(
          contained ? 'mx-0' : 'mx-4',
          'mb-2 flex items-center justify-between gap-2 font-mono text-[10px] tracking-wide text-(--ink-tertiary) tabular-nums'
        )}
      >
        <span className="truncate">{parts.join(' · ')}</span>
      </div>
    );
  };

  return (
    <div className="w-full">
      <div className={cn(contained ? 'mt-0 px-0 py-1' : 'mt-2 px-4 pt-3 pb-1', 'space-y-2 select-none')}>
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <PaperInput
              ref={searchInputRef}
              size="sm"
              enterKeyHint="search"
              value={searchQuery}
              onFocus={() => setIsSearchFocused(true)}
              onBlur={() => {
                if (!searchQuery.trim()) {
                  setIsSearchFocused(false);
                }
              }}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索流水..."
              leftIcon={<Search className="size-3.5" />}
              clearable
              onClear={() => {
                setSearchQuery('');
                searchInputRef.current?.focus();
              }}
              inputClassName="font-mono"
            />
          </div>

          {isSearchExpanded ? (
            <PaperButton
              size="compact"
              variant="ghost"
              className="shrink-0 px-2 font-normal text-(--ink-secondary)"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setSearchQuery('');
                setIsSearchFocused(false);
                searchInputRef.current?.blur();
              }}
            >
              取消
            </PaperButton>
          ) : (
            <div className="shrink-0">
              <SegToggle
                options={filterOptions}
                value={effectiveFilter}
                onChange={(val) => {
                  if (externalFreshTxId) {
                    setDismissedFreshId(externalFreshTxId);
                    onClearFreshTx?.();
                  }
                  setFilter(val as 'all' | 'reimbursable' | 'major');
                  setFilterAnimState({ periodKey, active: true });
                }}
                size="sm"
                fullWidth={false}
              />
            </div>
          )}
        </div>
      </div>

      {(() => {
        const useFilterAnim = filterAnimState.active && filterAnimState.periodKey === periodKey;
        let surfaceAnimClass = '';
        if (useFilterAnim) {
          surfaceAnimClass = 'filter-fade-enter';
        } else if (!isSearching && periodDirection === 'next') {
          surfaceAnimClass = 'period-shift-next';
        } else if (!isSearching && periodDirection === 'prev') {
          surfaceAnimClass = 'period-shift-prev';
        }
        let surfaceKey = periodKey ?? effectiveFilter;
        if (isSearching) {
          surfaceKey = `search-${effectiveFilter}`;
        } else if (useFilterAnim) {
          surfaceKey = `${periodKey ?? 'static'}-${effectiveFilter}`;
        }

        if (sortedDates.length === 0) {
          if (periodDirection && periodKey && !useFilterAnim && !isSearching) {
            return (
              <div key={periodKey} className={surfaceAnimClass || undefined}>
                {renderEmptyOrLoading()}
              </div>
            );
          }
          return renderEmptyOrLoading();
        }

        return (
          <section key={surfaceKey} className={cn(surfaceAnimClass, 'relative mt-2 pb-4')} id="ledgerSurface">
            {renderFilterSummaryBar()}
            {uiStyle === 'modern' ? (
              <ModernTransactionGroup
                visibleDates={visibleDates}
                groups={groups}
                offsetMap={offsetMap}
                expenseNoteMap={expenseNoteMap}
                catMap={catMap}
                acctMap={acctMap}
                activeFreshId={activeFreshId}
                contained={contained}
                isSearching={isSearching || showFullDate}
                onSelectTransaction={onSelectTransaction}
              />
            ) : (
              <PaperTransactionGroup
                visibleDates={visibleDates}
                groups={groups}
                offsetMap={offsetMap}
                expenseNoteMap={expenseNoteMap}
                catMap={catMap}
                acctMap={acctMap}
                activeFreshId={activeFreshId}
                contained={contained}
                isSearching={isSearching || showFullDate}
                onSelectTransaction={onSelectTransaction}
              />
            )}

            <div ref={sentinelRef} className="mt-2 flex h-6 items-center justify-center">
              {hasMore ? (
                <span className="text-[11px] text-(--ink-faint) opacity-60">
                  正在加载更多流水...
                </span>
              ) : (
                sortedDates.length > 0 && !isSearching && effectiveFilter === 'all' && (
                  <span className="font-mono text-[10px] tracking-wider text-(--ink-tertiary)/50">
                    已加载全部 {filteredTransactions.length} 笔流水
                  </span>
                )
              )}
            </div>
          </section>
        );
      })()}
    </div>
  );
};

export default TransactionGroup;
