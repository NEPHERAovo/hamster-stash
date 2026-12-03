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

const OWNED_ROLE_LABELS: Record<string, string> = {
  buy: '购入',
  maintenance: '维护',
  sell: '售出',
  profit: '收益',
};

const COLOR_MODE_LABELS: Record<string, string> = {
  light: '浅色',
  dark: '深色',
  auto: '跟随系统',
};

const UI_STYLE_LABELS: Record<string, string> = {
  paper: '纸张',
  modern: '现代',
};

function buildLookupMaps(plan: SyncDiffPlan | null): ReviewLookupMaps {
  const itemNames = new Map<string, string>();
  const categories = new Map<string, Category>();
  const accounts = new Map<string, Account>();
  for (const snap of plan ? [plan.localSnapshot, plan.remoteSnapshot, plan.baseSnapshot] : []) {
    if (!snap) continue;
    for (const c of snap.categories || []) if (c.id && !categories.has(c.id)) categories.set(c.id, c);
    for (const a of snap.accounts || []) if (a.id && !accounts.has(a.id)) accounts.set(a.id, a);
    for (const entry of Array.isArray(snap.plugins?.data) ? snap.plugins.data : []) {
      const rec = entry as { id?: string; data?: { name?: string } };
      if (rec.id && rec.data?.name && !itemNames.has(rec.id)) itemNames.set(rec.id, rec.data.name);
    }
  }
  return { itemNames, categories, accounts };
}

function formatCategoryTypeLabel(type: Category['type']): string {
  return type === 'income' ? '收入' : '支出';
}

function formatTxExtSummary(
  tx: Transaction | undefined,
  itemNameMap: Map<string, string>,
  explicitEmpty: boolean
): string {
  const parts: string[] = [];
  const owned = tx?.ext?.['owned-items'] as { itemId?: string; itemRole?: string } | undefined;
  if (owned?.itemId) {
    const name = itemNameMap.get(owned.itemId) || owned.itemId;
    const role = owned.itemRole ? OWNED_ROLE_LABELS[owned.itemRole] || owned.itemRole : '';
    parts.push(role ? `物品:${name}(${role})` : `物品:${name}`);
  }
  const amortize = tx?.ext?.amortize as { enabled?: boolean; months?: number } | undefined;
  if (amortize?.enabled && amortize.months) {
    parts.push(`分摊${amortize.months}期`);
  }
  if (parts.length > 0) return parts.join(' · ');
  return explicitEmpty ? '无扩展关联' : '';
}

function formatSettingSummary(id: string, entity: Record<string, unknown>): string {
  if (id === 'app_theme') {
    const mode = typeof entity.colorMode === 'string' ? COLOR_MODE_LABELS[entity.colorMode] || entity.colorMode : '';
    const style = typeof entity.uiStyle === 'string' ? UI_STYLE_LABELS[entity.uiStyle] || '' : '';
    const theme = typeof entity.themeId === 'string' ? entity.themeId.replace(/^theme-/, '') : '';
    return [mode, style, theme].filter(Boolean).join(' · ') || '主题配置';
  }
  const nested = entity.settings as Record<string, unknown> | undefined;
  if (nested && typeof nested === 'object') {
    const parts: string[] = [];
    if (typeof nested.enabled === 'boolean') parts.push(nested.enabled ? '已启用' : '已停用');
    if (typeof nested.sortBy === 'string') parts.push(`排序:${nested.sortBy}`);
    if (parts.length > 0) return parts.join(' · ');
  }
  const keys = Object.keys(entity).filter((k) => k !== 'id' && k !== 'createdAt' && k !== 'updatedAt');
  return keys.length > 0 ? keys.slice(0, 3).join(', ') : '已更新';
}

function getDiffFieldLabels(item: SyncDiffItem): string[] {
  const loc = item.localEntity as Record<string, unknown> | undefined;
  const rem = item.remoteEntity as Record<string, unknown> | undefined;
  if (!loc || !rem || loc.deletedAt || rem.deletedAt) return [];

  if (item.collection === 'transactions') {
    const a = loc as unknown as Transaction;
    const b = rem as unknown as Transaction;
    const checks: Array<[boolean, string]> = [
      [a.type !== b.type, '类型'],
      [a.amount !== b.amount, '金额'],
      [a.date !== b.date, '日期'],
      [a.createdAt !== b.createdAt, '时间'],
      [a.categoryId !== b.categoryId, '分类'],
      [a.accountId !== b.accountId || a.toAccountId !== b.toAccountId, '账户'],
      [(a.note || '') !== (b.note || ''), '备注'],
      [Boolean(a.isPlanned) !== Boolean(b.isPlanned), '入账状态'],
      [
        Boolean(a.isReimbursable) !== Boolean(b.isReimbursable) ||
          a.reimburseStatus !== b.reimburseStatus ||
          a.offsetTransactionId !== b.offsetTransactionId,
        '报销',
      ],
      [
        a.loanDirection !== b.loanDirection ||
          a.loanRole !== b.loanRole ||
          a.loanStatus !== b.loanStatus ||
          a.repaidAmount !== b.repaidAmount,
        '借贷',
      ],
      [!areValuesCanonicallyEqual(a.ext, b.ext), '扩展关联'],
      [!areValuesCanonicallyEqual(a.voucher, b.voucher), '凭证'],
    ];
    return checks.filter(([changed]) => changed).map(([, label]) => label);
  }

  if (item.collection === 'categories') {
    const a = loc as unknown as Category;
    const b = rem as unknown as Category;
    const checks: Array<[boolean, string]> = [
      [a.name !== b.name, '名称'],
      [a.type !== b.type, '类型'],
      [Boolean(a.isArchived) !== Boolean(b.isArchived), '归档'],
      [a.icon !== b.icon || a.color !== b.color, '样式'],
      [a.sortOrder !== b.sortOrder, '排序'],
    ];
    return checks.filter(([changed]) => changed).map(([, label]) => label);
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
    const cat = lookups.categories.get(tx.categoryId);
    const showCatType = diffFields.includes('分类');
    let categoryLabel = '';
    if (tx.type === 'expense' || tx.type === 'income') {
      if (!cat) categoryLabel = tx.categoryId ? `分类:${tx.categoryId}` : '';
      else categoryLabel = showCatType ? `${cat.name}(${formatCategoryTypeLabel(cat.type)})` : cat.name;
    }
    const accountLabel = diffFields.includes('账户')
      ? lookups.accounts.get(tx.accountId)?.name || tx.accountId
      : '';
    const timeLabel = diffFields.includes('时间') && tx.createdAt ? tx.createdAt.slice(11, 19) : '';
    let plannedLabel = '';
    if (diffFields.includes('入账状态')) {
      plannedLabel = tx.isPlanned ? '待入账' : '已入账';
    }
    const extLabel = formatTxExtSummary(tx, lookups.itemNames, diffFields.includes('扩展关联'));
    return [tx.date, timeLabel, amount, categoryLabel, accountLabel, plannedLabel, tx.note || '无备注', extLabel]
      .filter(Boolean)
      .join(' · ');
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
  return formatSettingSummary(item.id, entity);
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
