import React, { useEffect, useMemo, useState } from 'react';
import { CheckIcon as Check, CaretDownIcon as ChevronDown } from '@phosphor-icons/react';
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
import { THEME_OPTIONS } from '../../stores/useThemeStore';
import { getIconLabel } from '../../utils/categoryIcons';
import { pluginManager } from '../../core/plugin/PluginManager';
import { PaperModal } from '../ui/PaperModal';
import { PaperButton } from '../ui/PaperButton';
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

function formatItemBadge(item: SyncDiffItem): string {
  if (item.reason === 'both_modified') return '两端冲突';
  if (item.reason === 'no_base_diverged') return '数据不一致';
  return `云端${formatKindLabel(item.kind)}`;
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
  paper: '手帐拟物',
  modern: '液态玻璃',
};

const SETTING_TITLE_LABELS: Record<string, string> = {
  app_theme: '主题与外观',
  app_preferences: '记账偏好',
};

function resolveSettingTitleLabel(id: string): string {
  if (SETTING_TITLE_LABELS[id]) return SETTING_TITLE_LABELS[id];
  const plugin = pluginManager.getPlugins().find((p) => p.manifest.id === id);
  return plugin ? `${plugin.manifest.name}插件` : id;
}

const THEME_NAME_MAP = new Map(THEME_OPTIONS.map((t) => [t.id, t.name]));

const REIMBURSE_STATUS_LABELS: Record<string, string> = {
  pending: '待报销',
  reimbursed: '已报销',
};

const LOAN_DIRECTION_LABELS: Record<string, string> = {
  lend: '借出',
  borrow: '借入',
};

const LOAN_STATUS_LABELS: Record<string, string> = {
  pending: '未结清',
  partial: '部分归还',
  settled: '已结清',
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
  if (tx?.ext) {
    for (const [extKey, extVal] of Object.entries(tx.ext)) {
      if (extKey === 'amortize' || !extVal || typeof extVal !== 'object') continue;
      const linked = extVal as { itemId?: string; itemRole?: string };
      if (linked.itemId) {
        const name = itemNameMap.get(linked.itemId) || linked.itemId;
        const role = linked.itemRole ? OWNED_ROLE_LABELS[linked.itemRole] || linked.itemRole : '';
        parts.push(role ? `关联:${name}(${role})` : `关联:${name}`);
      }
    }
  }
  const amortize = tx?.ext?.amortize as { enabled?: boolean; months?: number } | undefined;
  if (amortize?.enabled && amortize.months) {
    parts.push(`分摊${amortize.months}期`);
  }
  if (parts.length > 0) return parts.join('，');
  return explicitEmpty ? '无扩展关联' : '';
}

function formatSettingSummary(id: string, entity: Record<string, unknown>): string {
  if (id === 'app_theme') {
    const mode = typeof entity.colorMode === 'string' ? COLOR_MODE_LABELS[entity.colorMode] || entity.colorMode : '';
    const style = typeof entity.uiStyle === 'string' ? UI_STYLE_LABELS[entity.uiStyle] || '' : '';
    const rawTheme = typeof entity.themeId === 'string' ? entity.themeId : '';
    const theme = rawTheme ? THEME_NAME_MAP.get(rawTheme) || rawTheme.replace(/^theme-/, '') : '';
    return [mode, style, theme].filter(Boolean).join(' / ') || '主题配置';
  }
  const nested = entity.settings as Record<string, unknown> | undefined;
  if (nested && typeof nested === 'object') {
    const parts: string[] = [];
    if (typeof nested.enabled === 'boolean') parts.push(nested.enabled ? '已启用' : '已停用');
    if (typeof nested.sortBy === 'string') parts.push(`排序:${nested.sortBy}`);
    if (parts.length > 0) return parts.join(' / ');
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

  if (item.collection === 'accounts') {
    const a = loc as unknown as Account;
    const b = rem as unknown as Account;
    const checks: Array<[boolean, string]> = [
      [a.name !== b.name, '名称'],
      [a.balance !== b.balance, '余额'],
      [a.type !== b.type, '类型'],
      [(a.creditLimit ?? 0) !== (b.creditLimit ?? 0), '信用额度'],
      [a.billingDay !== b.billingDay, '账单日'],
      [a.repaymentDay !== b.repaymentDay, '还款日'],
      [(a.includeInNetWorth !== false) !== (b.includeInNetWorth !== false), '计入净资产'],
      [Boolean(a.autoRepay) !== Boolean(b.autoRepay), '自动还款'],
      [Boolean(a.isArchived) !== Boolean(b.isArchived), '归档'],
      [a.icon !== b.icon, '图标'],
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
    return [tx?.date, title, amount].filter(Boolean).join(' / ');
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
    return `插件数据: ${data?.name || item.id}`;
  }
  return `配置: ${resolveSettingTitleLabel(item.id)}`;
}

function formatReimburseDetail(tx: Transaction): string {
  if (tx.offsetTransactionId) return '抵扣回款';
  if (tx.reimburseStatus) return REIMBURSE_STATUS_LABELS[tx.reimburseStatus] || tx.reimburseStatus;
  if (tx.isReimbursable) return '待报销';
  return '非报销';
}

function formatLoanDetail(tx: Transaction): string {
  const parts: string[] = [];
  if (tx.loanDirection) parts.push(LOAN_DIRECTION_LABELS[tx.loanDirection] || tx.loanDirection);
  if (tx.loanStatus) parts.push(LOAN_STATUS_LABELS[tx.loanStatus] || tx.loanStatus);
  if (typeof tx.repaidAmount === 'number' && tx.repaidAmount > 0) {
    parts.push(`已还¥${centsToYuan(tx.repaidAmount)}`);
  }
  return parts.join('/') || '无借贷标记';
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
    const reimburseLabel = diffFields.includes('报销') ? formatReimburseDetail(tx) : '';
    const loanLabel = diffFields.includes('借贷') ? formatLoanDetail(tx) : '';
    let voucherLabel = '';
    if (diffFields.includes('凭证')) {
      voucherLabel = tx.voucher ? '有凭证' : '无凭证';
    }
    const extLabel = formatTxExtSummary(tx, lookups.itemNames, diffFields.includes('扩展关联'));
    return [
      tx.date,
      timeLabel,
      amount,
      categoryLabel,
      accountLabel,
      plannedLabel,
      reimburseLabel,
      loanLabel,
      voucherLabel,
      tx.note || '无备注',
      extLabel,
    ]
      .filter(Boolean)
      .join(' / ');
  }
  if (item.collection === 'accounts') {
    const acct = entity as unknown as Account;
    const extra: string[] = [];
    if (diffFields.includes('信用额度')) {
      extra.push(`额度¥${centsToYuan(acct.creditLimit ?? 0)}`);
    }
    if (diffFields.includes('账单日')) {
      extra.push(acct.billingDay ? `账单日${acct.billingDay}日` : '未设账单日');
    }
    if (diffFields.includes('还款日')) {
      extra.push(acct.repaymentDay ? `还款日${acct.repaymentDay}日` : '未设还款日');
    }
    if (diffFields.includes('计入净资产')) {
      extra.push(acct.includeInNetWorth !== false ? '计入净资产' : '不计入净资产');
    }
    if (diffFields.includes('自动还款')) {
      extra.push(acct.autoRepay ? '自动还款开' : '自动还款关');
    }
    if (diffFields.includes('图标') && acct.icon) {
      extra.push(`图标:${getIconLabel(acct.icon)}`);
    }
    return [acct.name, `¥${centsToYuan(acct.balance)}`, ...extra, acct.isArchived ? '已归档' : '']
      .filter(Boolean)
      .join(' / ');
  }
  if (item.collection === 'categories') {
    const cat = entity as unknown as Category;
    const extra: string[] = [];
    if (diffFields.includes('样式') && cat.icon) {
      extra.push(`图标:${getIconLabel(cat.icon)}`);
    }
    if (diffFields.includes('排序')) {
      extra.push(`排序#${cat.sortOrder}`);
    }
    return [cat.name, formatCategoryTypeLabel(cat.type), ...extra, cat.isArchived ? '已归档' : '']
      .filter(Boolean)
      .join(' / ');
  }
  if (item.collection === 'plugin_data') {
    const data = entity.data as { name?: string; status?: string } | undefined;
    return [data?.name || '插件条目', data?.status].filter(Boolean).join(' / ');
  }
  return formatSettingSummary(item.id, entity);
}

export const SyncReviewModal: React.FC<SyncReviewModalProps> = ({
  isOpen,
  plan,
  onClose,
  onConfirm,
}) => {
  const conflictItems = useMemo(() => plan?.conflictItems || [], [plan]);
  const incomingItems = useMemo(() => plan?.incomingItems || [], [plan]);
  const reviewItems = useMemo(
    () => [...conflictItems, ...incomingItems],
    [conflictItems, incomingItems]
  );

  const lookups = useMemo(() => buildLookupMaps(plan), [plan]);

  const [resolutions, setResolutions] = useState<Record<string, SyncResolutionChoice>>({});
  const [isApplying, setIsApplying] = useState(false);
  const [isIncomingExpanded, setIsIncomingExpanded] = useState(true);

  useEffect(() => {
    if (!plan) return;
    const initial: Record<string, SyncResolutionChoice> = {};
    for (const item of [...plan.conflictItems, ...plan.incomingItems]) {
      initial[item.key] = item.recommendedResolution;
    }
    setResolutions(initial);
    setIsIncomingExpanded(plan.conflictItems.length === 0);
  }, [plan]);

  const handleSelectAllRemote = () => {
    const next: Record<string, SyncResolutionChoice> = {};
    for (const item of reviewItems) {
      next[item.key] = 'remote';
    }
    setResolutions(next);
  };

  const handleSelectConflictsLocal = () => {
    const targetItems = conflictItems.length > 0 ? conflictItems : reviewItems;
    setResolutions((prev) => {
      const next = { ...prev };
      for (const item of targetItems) {
        next[item.key] = 'local';
      }
      return next;
    });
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

  const conflictCount = conflictItems.length;
  const incomingCount = incomingItems.length;
  const pushCount = plan?.pushItems.length || 0;

  const renderDiffItemCard = (item: SyncDiffItem) => {
    const currentChoice = resolutions[item.key] || item.recommendedResolution;
    const isLocalSelected = currentChoice === 'local';
    const isRemoteSelected = currentChoice === 'remote';
    const isConflict = item.source === 'conflict';
    const diffFields = getDiffFieldLabels(item);
    const localSummary = formatSideSummary(
      item,
      item.localEntity as Record<string, unknown> | undefined,
      lookups,
      diffFields
    );
    const remoteSummary = formatSideSummary(
      item,
      item.remoteEntity as Record<string, unknown> | undefined,
      lookups,
      diffFields
    );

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
            {formatItemBadge(item)}
          </span>
        </div>

        {diffFields.length > 0 && (
          <div className="font-mono text-[10px] text-(--ink-tertiary)">
            差异字段：{diffFields.join('、')}
          </div>
        )}

        <div
          role="radiogroup"
          aria-label={formatEntityHeadline(item)}
          className="space-y-1.5 font-mono text-[10px]"
        >
          <PaperButton
            type="button"
            variant="ghost"
            size="flush"
            fullWidth
            role="radio"
            aria-checked={isLocalSelected}
            disabled={isApplying}
            onClick={() => setResolutions((prev) => ({ ...prev, [item.key]: 'local' }))}
            className={cn(
              'flex h-auto items-start justify-between gap-2 rounded-(--radius-xs) border px-2.5 py-2 text-left whitespace-normal transition-colors',
              isLocalSelected
                ? 'border-(--color-accent) bg-(--paper-sunken) font-semibold text-(--ink-solid)'
                : 'border-(--rule-hairline)/60 bg-(--paper-sunken)/35 font-normal text-(--ink-tertiary) opacity-70 hover:opacity-95'
            )}
          >
            <span className="flex shrink-0 items-center gap-1 pt-0.5">
              <span
                className={cn(
                  'flex size-3.5 items-center justify-center rounded-full border',
                  isLocalSelected
                    ? 'border-(--color-accent) bg-(--color-accent) text-white'
                    : 'border-(--ink-faint)'
                )}
              >
                {isLocalSelected && <Check className="stroke-2.5 size-2.5" />}
              </span>
              <span>本地</span>
            </span>
            <span className="line-clamp-2 min-w-0 flex-1 text-right leading-snug break-words">
              {localSummary}
            </span>
          </PaperButton>

          <PaperButton
            type="button"
            variant="ghost"
            size="flush"
            fullWidth
            role="radio"
            aria-checked={isRemoteSelected}
            disabled={isApplying}
            onClick={() => setResolutions((prev) => ({ ...prev, [item.key]: 'remote' }))}
            className={cn(
              'flex h-auto items-start justify-between gap-2 rounded-(--radius-xs) border px-2.5 py-2 text-left whitespace-normal transition-colors',
              isRemoteSelected
                ? 'border-(--color-accent) bg-(--paper-sunken) font-semibold text-(--ink-solid)'
                : 'border-(--rule-hairline)/60 bg-(--paper-sunken)/35 font-normal text-(--ink-tertiary) opacity-70 hover:opacity-95'
            )}
          >
            <span className="flex shrink-0 items-center gap-1 pt-0.5">
              <span
                className={cn(
                  'flex size-3.5 items-center justify-center rounded-full border',
                  isRemoteSelected
                    ? 'border-(--color-accent) bg-(--color-accent) text-white'
                    : 'border-(--ink-faint)'
                )}
              >
                {isRemoteSelected && <Check className="stroke-2.5 size-2.5" />}
              </span>
              <span>云端</span>
            </span>
            <span className="line-clamp-2 min-w-0 flex-1 text-right leading-snug break-words">
              {remoteSummary}
            </span>
          </PaperButton>
        </div>
      </div>
    );
  };

  return (
    <PaperModal
      isOpen={isOpen}
      onClose={onClose}
      title="云端变更确认"
    >
      <div className="space-y-3 p-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-(--radius-sm) border border-(--rule-hairline) bg-(--paper-sunken)/60 p-2.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-(--ink-secondary)">
            <span>冲突 {conflictCount}</span>
            <span>云端下发 {incomingCount}</span>
            <span>本地待推 {pushCount}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <PaperButton
              size="xs"
              variant="secondary"
              onClick={handleSelectAllRemote}
              disabled={isApplying}
            >
              全部采用云端
            </PaperButton>
            <PaperButton
              size="xs"
              variant="secondary"
              onClick={handleSelectConflictsLocal}
              disabled={isApplying}
            >
              {conflictCount > 0 ? '冲突留本地' : '全部留本地'}
            </PaperButton>
          </div>
        </div>

        <div
          data-sheet-no-drag="true"
          className="max-h-[52vh] space-y-2.5 overflow-y-auto pr-0.5"
        >
          {conflictItems.length > 0 && (
            <div className="space-y-2">
              <div className="px-0.5 font-mono text-[11px] font-semibold text-(--color-expense)">
                待解决冲突 ({conflictCount})
              </div>
              {conflictItems.map(renderDiffItemCard)}
            </div>
          )}

          {incomingItems.length > 0 && (
            <div className="space-y-2">
              {conflictItems.length > 0 ? (
                <PaperButton
                  type="button"
                  variant="ghost"
                  size="flush"
                  fullWidth
                  aria-expanded={isIncomingExpanded}
                  onClick={() => setIsIncomingExpanded((prev) => !prev)}
                  className="flex h-auto items-center justify-between rounded-(--radius-xs) border border-(--rule-hairline) bg-(--paper-sunken)/50 px-2.5 py-2 font-mono text-[11px] font-medium text-(--ink-secondary)"
                >
                  <span>云端常规下发 ({incomingCount})</span>
                  <ChevronDown
                    className={cn(
                      'size-3.5 text-(--ink-tertiary) transition-transform duration-200',
                      isIncomingExpanded && 'rotate-180'
                    )}
                  />
                </PaperButton>
              ) : (
                <div className="px-0.5 font-mono text-[11px] font-semibold text-(--ink-secondary)">
                  云端常规下发 ({incomingCount})
                </div>
              )}
              {isIncomingExpanded && incomingItems.map(renderDiffItemCard)}
            </div>
          )}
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
