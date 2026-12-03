import React, { useEffect, useMemo, useState } from 'react';
import { CheckIcon as Check } from '@phosphor-icons/react';
import {
  areValuesCanonicallyEqual,
  type SyncDiffItem,
  type SyncDiffPlan,
  type SyncResolutionChoice,
} from '../../domain/sync/diffMerger';
import type { Transaction } from '../../types/transaction';
import type { Account } from '../../types/account';
import type { Category } from '../../types/category';
import { centsToYuan } from '../../domain/finance/balanceCalculator';
import { PaperModal } from '../ui/PaperModal';
import { PaperButton } from '../ui/PaperButton';
import { DotSeparated } from '../ui/DotSeparated';
import { cn } from '../../utils/cn';

export interface SyncReviewModalProps {
  isOpen: boolean;
  plan: SyncDiffPlan | null;
  onClose: () => void;
  onConfirm: (resolutions: Record<string, SyncResolutionChoice>) => Promise<void>;
}

function formatKindLabel(kind: SyncDiffItem['kind']): string {
  if (kind === 'add') return '新增';
  if (kind === 'delete') return '删除';
  return '修改';
}

function formatReasonLabel(item: SyncDiffItem): string {
  if (item.reason === 'cross_id_duplicate') return '同消费双份';
  if (item.reason === 'both_modified') return '两端冲突';
  if (item.reason === 'no_base_diverged') return '数据不一致';
  return '云端下发';
}

interface ReviewLookupMaps {
  itemNames: Map<string, string>;
  categories: Map<string, Category>;
  accounts: Map<string, Account>;
}

function buildLookupMaps(plan: SyncDiffPlan | null): ReviewLookupMaps {
  const itemNames = new Map<string, string>();
  const categories = new Map<string, Category>();
  const accounts = new Map<string, Account>();
  if (!plan) return { itemNames, categories, accounts };
  const snapshots = [plan.localSnapshot, plan.remoteSnapshot, plan.baseSnapshot];
  for (const snap of snapshots) {
    if (!snap) continue;
    for (const cat of snap.categories || []) {
      if (cat.id && !categories.has(cat.id)) {
        categories.set(cat.id, cat);
      }
    }
    for (const acct of snap.accounts || []) {
      if (acct.id && !accounts.has(acct.id)) {
        accounts.set(acct.id, acct);
      }
    }
    const pluginData = snap.plugins?.data;
    if (!Array.isArray(pluginData)) continue;
    for (const entry of pluginData) {
      const record = entry as { id?: string; data?: { name?: string } };
      if (record.id && record.data?.name && !itemNames.has(record.id)) {
        itemNames.set(record.id, record.data.name);
      }
    }
  }
  return { itemNames, categories, accounts };
}

function getTxOwnedLabel(tx: Transaction | undefined, itemNameMap: Map<string, string>): string {
  const owned = tx?.ext?.['owned-items'] as { itemId?: string } | undefined;
  if (!owned?.itemId) return '';
  const itemName = itemNameMap.get(owned.itemId);
  return itemName ? `关联:${itemName}` : '含物品关联';
}

function formatCategoryTypeLabel(type: Category['type']): string {
  return type === 'income' ? '收入' : '支出';
}

function formatTxCategoryLabel(
  categoryId: string | undefined,
  categoryMap: Map<string, Category>,
  includeType: boolean
): string {
  if (!categoryId) return '';
  const cat = categoryMap.get(categoryId);
  if (!cat) return `分类:${categoryId}`;
  if (includeType) {
    return `${cat.name}(${formatCategoryTypeLabel(cat.type)})`;
  }
  return cat.name;
}

function getDiffFieldLabels(item: SyncDiffItem): string[] {
  const loc = item.localEntity as Record<string, unknown> | undefined;
  const rem = item.remoteEntity as Record<string, unknown> | undefined;
  if (!loc || !rem || loc.deletedAt || rem.deletedAt) return [];

  if (item.collection === 'transactions') {
    const a = loc as unknown as Transaction;
    const b = rem as unknown as Transaction;
    const labels: string[] = [];
    if (a.type !== b.type) labels.push('类型');
    if (a.amount !== b.amount) labels.push('金额');
    if (a.date !== b.date) labels.push('日期');
    if (a.categoryId !== b.categoryId) labels.push('分类');
    if (a.accountId !== b.accountId || a.toAccountId !== b.toAccountId) labels.push('账户');
    if ((a.note || '') !== (b.note || '')) labels.push('备注');
    if (a.reconcileDiff !== b.reconcileDiff) labels.push('平账差额');
    if (
      Boolean(a.isReimbursable) !== Boolean(b.isReimbursable) ||
      a.reimburseStatus !== b.reimburseStatus ||
      a.reimburseTarget !== b.reimburseTarget ||
      a.offsetTransactionId !== b.offsetTransactionId
    ) {
      labels.push('报销');
    }
    if (
      a.loanDirection !== b.loanDirection ||
      a.loanRole !== b.loanRole ||
      a.loanStatus !== b.loanStatus ||
      a.repaidAmount !== b.repaidAmount ||
      a.loanParty !== b.loanParty ||
      a.relatedLoanId !== b.relatedLoanId
    ) {
      labels.push('借贷');
    }
    if (!areValuesCanonicallyEqual(a.tags, b.tags)) labels.push('标签');
    if (!areValuesCanonicallyEqual(a.ext, b.ext)) labels.push('扩展关联');
    if (!areValuesCanonicallyEqual(a.voucher, b.voucher)) labels.push('凭证');
    return labels;
  }

  if (item.collection === 'categories') {
    const a = loc as unknown as Category;
    const b = rem as unknown as Category;
    const labels: string[] = [];
    if (a.name !== b.name) labels.push('名称');
    if (a.type !== b.type) labels.push('类型');
    if (Boolean(a.isArchived) !== Boolean(b.isArchived)) labels.push('归档');
    if (a.icon !== b.icon || a.color !== b.color) labels.push('样式');
    if (a.sortOrder !== b.sortOrder) labels.push('排序');
    return labels;
  }

  return [];
}

function formatEntityHeadline(item: SyncDiffItem): string {
  const entity = (item.remoteEntity || item.localEntity) as Record<string, unknown> | undefined;
  if (item.collection === 'transactions') {
    const tx = entity as unknown as Transaction | undefined;
    const prefix = tx?.type === 'income' ? '+' : '-';
    const amount = tx?.amount !== undefined ? `${prefix}¥${centsToYuan(tx.amount)}` : '';
    const title = tx?.note || tx?.date || item.id;
    return [tx?.date, title, amount].filter(Boolean).join(' · ');
  }
  if (item.collection === 'accounts') {
    const acct = entity as unknown as Account | undefined;
    return `账户: ${acct?.name || item.id}`;
  }
  if (item.collection === 'categories') {
    const cat = entity as unknown as Category | undefined;
    const typeLabel = cat ? `(${formatCategoryTypeLabel(cat.type)})` : '';
    return `分类: ${cat?.name || item.id}${typeLabel}`;
  }
  if (item.collection === 'plugin_data') {
    const data = entity?.data as { name?: string } | undefined;
    return `物品数据: ${data?.name || item.id}`;
  }
  return `配置: ${item.id}`;
}

function formatSideSummary(
  item: SyncDiffItem,
  entity: Record<string, unknown> | undefined,
  lookups: ReviewLookupMaps,
  diffFields: string[]
): string {
  if (!entity) return '无记录';
  if (entity.deletedAt) return '已删除';
  if (item.collection === 'transactions') {
    const tx = entity as unknown as Transaction;
    const amount = `${tx.type === 'income' ? '+' : '-'}¥${centsToYuan(tx.amount)}`;
    const categoryChanged = diffFields.includes('分类');
    const accountChanged = diffFields.includes('账户');
    const categoryLabel =
      tx.type === 'expense' || tx.type === 'income'
        ? formatTxCategoryLabel(tx.categoryId, lookups.categories, categoryChanged)
        : '';
    const accountName = accountChanged ? lookups.accounts.get(tx.accountId)?.name || tx.accountId : '';
    const parts = [
      tx.date,
      amount,
      categoryLabel,
      accountName,
      tx.note || '无备注',
      getTxOwnedLabel(tx, lookups.itemNames),
    ].filter(Boolean);
    return parts.join(' · ');
  }
  if (item.collection === 'accounts') {
    const acct = entity as unknown as Account;
    return [acct.name, `¥${centsToYuan(acct.balance)}`, acct.isArchived ? '已归档' : '']
      .filter(Boolean)
      .join(' · ');
  }
  if (item.collection === 'categories') {
    const cat = entity as unknown as Category;
    return [cat.name, formatCategoryTypeLabel(cat.type), cat.isArchived ? '已归档' : '']
      .filter(Boolean)
      .join(' · ');
  }
  if (item.collection === 'plugin_data') {
    const data = entity.data as { name?: string; status?: string } | undefined;
    return [data?.name || '插件条目', data?.status].filter(Boolean).join(' · ');
  }
  return '已更新';
}

export const SyncReviewModal: React.FC<SyncReviewModalProps> = ({
  isOpen,
  plan,
  onClose,
  onConfirm,
}) => {
  const reviewItems = useMemo(() => {
    if (!plan) return [];
    return [...plan.conflictItems, ...plan.incomingItems];
  }, [plan]);

  const lookups = useMemo(() => buildLookupMaps(plan), [plan]);

  const [resolutions, setResolutions] = useState<Record<string, SyncResolutionChoice>>({});
  const [isApplying, setIsApplying] = useState(false);

  useEffect(() => {
    if (!plan) return;
    const initial: Record<string, SyncResolutionChoice> = {};
    for (const item of [...plan.conflictItems, ...plan.incomingItems]) {
      initial[item.key] = item.recommendedResolution;
    }
    setResolutions(initial);
  }, [plan]);

  const handleSelectAll = (choice: SyncResolutionChoice) => {
    const next: Record<string, SyncResolutionChoice> = {};
    for (const item of reviewItems) {
      next[item.key] = choice;
    }
    setResolutions(next);
  };

  const handleConfirm = async () => {
    if (isApplying) return;
    setIsApplying(true);
    try {
      await onConfirm(resolutions);
    } finally {
      setIsApplying(false);
    }
  };

  const conflictCount = plan?.conflictItems.length || 0;
  const incomingCount = plan?.incomingItems.length || 0;
  const pushCount = plan?.pushItems.length || 0;

  return (
    <PaperModal
      isOpen={isOpen}
      onClose={onClose}
      title="云端变更确认"
    >
      <div className="space-y-3 p-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-(--radius-sm) border border-(--rule-hairline) bg-(--paper-sunken)/60 p-2.5">
          <DotSeparated
            className="font-mono text-[11px] text-(--ink-secondary)"
            separatorClassName="mx-1.5 text-(--ink-faint)"
          >
            <span>冲突 {conflictCount}</span>
            <span>云端下发 {incomingCount}</span>
            <span>本地待推 {pushCount}</span>
          </DotSeparated>
          <div className="flex items-center gap-1.5">
            <PaperButton
              size="xs"
              variant="secondary"
              onClick={() => handleSelectAll('remote')}
              disabled={isApplying}
            >
              全部采用云端
            </PaperButton>
            <PaperButton
              size="xs"
              variant="secondary"
              onClick={() => handleSelectAll('local')}
              disabled={isApplying}
            >
              全部保留本地
            </PaperButton>
          </div>
        </div>

        <div
          data-sheet-no-drag="true"
          className="max-h-[52vh] space-y-2 overflow-y-auto pr-0.5"
        >
          {reviewItems.map((item) => {
            const currentChoice = resolutions[item.key] || item.recommendedResolution;
            const isLocalSelected = currentChoice === 'local';
            const isRemoteSelected = currentChoice === 'remote';
            const isConflict = item.source === 'conflict';
            const diffFields = getDiffFieldLabels(item);
            return (
              <div
                key={item.key}
                className={cn(
                  'space-y-2 rounded-(--radius-sm) border bg-(--paper-sheet) p-2.5',
                  isConflict ? 'border-(--color-expense)/40' : 'border-(--rule-hairline)'
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-(--ink-primary)">
                    {formatEntityHeadline(item)}
                  </span>
                  <span
                    className={cn(
                      'shrink-0 rounded-(--badge-radius) px-1.5 py-0.5 font-mono text-[10px]',
                      isConflict
                        ? 'bg-(--color-expense-bg) text-(--color-expense)'
                        : 'bg-(--color-income-bg) text-(--color-income)'
                    )}
                  >
                    {formatReasonLabel(item)} · {formatKindLabel(item.kind)}
                  </span>
                </div>

                {diffFields.length > 0 && (
                  <div className="font-mono text-[10px] text-(--ink-tertiary)">
                    差异字段：{diffFields.join(' · ')}
                  </div>
                )}

                <div className="space-y-1 font-mono text-[10px]">
                  <div
                    className={cn(
                      'flex items-center justify-between gap-2 rounded-(--radius-xs) border px-2 py-1.5 transition-colors',
                      isLocalSelected
                        ? 'border-(--ink-primary)/40 bg-(--paper-sunken) font-semibold text-(--ink-solid)'
                        : 'border-transparent bg-(--paper-sunken)/40 text-(--ink-tertiary) opacity-55'
                    )}
                  >
                    <span className="flex shrink-0 items-center gap-1">
                      {isLocalSelected && <Check className="size-3 shrink-0 stroke-2 text-(--ink-solid)" />}
                      <span>本地</span>
                    </span>
                    <span className="truncate">
                      {formatSideSummary(
                        item,
                        item.localEntity as Record<string, unknown> | undefined,
                        lookups,
                        diffFields
                      )}
                    </span>
                  </div>
                  <div
                    className={cn(
                      'flex items-center justify-between gap-2 rounded-(--radius-xs) border px-2 py-1.5 transition-colors',
                      isRemoteSelected
                        ? 'border-(--ink-primary)/40 bg-(--paper-sunken) font-semibold text-(--ink-solid)'
                        : 'border-transparent bg-(--paper-sunken)/40 text-(--ink-tertiary) opacity-55'
                    )}
                  >
                    <span className="flex shrink-0 items-center gap-1">
                      {isRemoteSelected && <Check className="size-3 shrink-0 stroke-2 text-(--ink-solid)" />}
                      <span>云端</span>
                    </span>
                    <span className="truncate">
                      {formatSideSummary(
                        item,
                        item.remoteEntity as Record<string, unknown> | undefined,
                        lookups,
                        diffFields
                      )}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                  <PaperButton
                    size="xs"
                    variant={isLocalSelected ? 'primary' : 'ghost'}
                    aria-pressed={isLocalSelected}
                    leftIcon={isLocalSelected ? <Check className="size-3 stroke-2" /> : undefined}
                    className={cn(!isLocalSelected && 'border border-(--rule-hairline) opacity-65')}
                    onClick={() =>
                      setResolutions((prev) => ({ ...prev, [item.key]: 'local' }))
                    }
                    disabled={isApplying}
                  >
                    保留本地
                  </PaperButton>
                  <PaperButton
                    size="xs"
                    variant={isRemoteSelected ? 'primary' : 'ghost'}
                    aria-pressed={isRemoteSelected}
                    leftIcon={isRemoteSelected ? <Check className="size-3 stroke-2" /> : undefined}
                    className={cn(!isRemoteSelected && 'border border-(--rule-hairline) opacity-65')}
                    onClick={() =>
                      setResolutions((prev) => ({ ...prev, [item.key]: 'remote' }))
                    }
                    disabled={isApplying}
                  >
                    采用云端
                  </PaperButton>
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-dashed border-(--rule-hairline) pt-2.5">
          <PaperButton
            variant="secondary"
            size="sm"
            onClick={onClose}
            disabled={isApplying}
          >
            暂不同步
          </PaperButton>
          <PaperButton
            variant="primary"
            size="sm"
            onClick={handleConfirm}
            disabled={isApplying || reviewItems.length === 0}
          >
            {isApplying ? '应用中...' : '确认合并'}
          </PaperButton>
        </div>
      </div>
    </PaperModal>
  );
};
