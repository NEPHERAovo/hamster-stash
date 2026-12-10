import React from 'react';
import { CheckIcon as Check, MagnifyingGlassIcon as Search } from '@phosphor-icons/react';
import {
  centsToYuan,
  cn,
  IconBadge,
  PaperCard,
  PaperButton,
  PaperInput,
  PaperSelect,
  AmountInput,
  SegToggle,
  PaperDateField,
  type Account,
  type Category,
  type Transaction,
} from '../../../plugin-sdk';

export interface ItemDisposePanelProps {
  dispositionMode: 'sold' | 'idle' | 'gifted' | 'scrapped';
  onChangeDispositionMode: (mode: 'sold' | 'idle' | 'gifted' | 'scrapped') => void;
  isAlreadyIdle?: boolean;
  sellSource: 'new' | 'existing';
  onChangeSellSource: (source: 'new' | 'existing') => void;
  searchQuery?: string;
  onChangeSearchQuery?: (query: string) => void;
  candidateIncomeTxs: Transaction[];
  hostCategories?: Category[];
  selectedIncomeTxId: string;
  onSelectIncomeTxId: (id: string) => void;
  sellPriceYuan: string;
  onChangeSellPriceYuan: (val: string) => void;
  sellAccountId: string;
  onChangeSellAccountId: (id: string) => void;
  accounts: Account[];
  disposeDate: string;
  onChangeDisposeDate: (date: string) => void;
  disposeNote: string;
  onChangeDisposeNote: (note: string) => void;
  isSubmittingDispose: boolean;
  onSubmit: (e: React.SyntheticEvent) => void;
  onClose: () => void;
}

export const ItemDisposePanel: React.FC<ItemDisposePanelProps> = ({
  dispositionMode,
  onChangeDispositionMode,
  isAlreadyIdle = false,
  sellSource,
  onChangeSellSource,
  searchQuery = '',
  onChangeSearchQuery,
  candidateIncomeTxs,
  hostCategories = [],
  selectedIncomeTxId,
  onSelectIncomeTxId,
  sellPriceYuan,
  onChangeSellPriceYuan,
  sellAccountId,
  onChangeSellAccountId,
  accounts,
  disposeDate,
  onChangeDisposeDate,
  disposeNote,
  onChangeDisposeNote,
  isSubmittingDispose,
  onSubmit,
  onClose,
}) => {
  const dateLabelMap: Record<'sold' | 'idle' | 'gifted' | 'scrapped', string> = {
    sold: '售出日期',
    idle: '闲置日期',
    gifted: '赠送日期',
    scrapped: '报废日期',
  };

  const notePlaceholderMap: Record<'sold' | 'idle' | 'gifted' | 'scrapped', string> = {
    sold: '输入售出说明',
    idle: '输入闲置原因',
    gifted: '如：赠予好友',
    scrapped: '如：损坏丢弃',
  };

  const modeOptions = [
    { value: 'sold', label: '售出' },
    ...(!isAlreadyIdle ? [{ value: 'idle', label: '闲置' }] : []),
    { value: 'gifted', label: '赠送' },
    { value: 'scrapped', label: '报废' },
  ];

  return (
    <PaperCard variant="elevated" rounded="md" padding="none" className="p-3.5">
      <form onSubmit={onSubmit} className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold text-(--ink-solid)">处置</div>
        <SegToggle
          options={modeOptions}
          value={dispositionMode}
          onChange={(val) => onChangeDispositionMode(val as 'sold' | 'idle' | 'gifted' | 'scrapped')}
          size="sm"
          fullWidth={false}
        />
      </div>

      {dispositionMode === 'sold' && (
        <SegToggle
          options={[
            { value: 'new', label: '新建收入' },
            { value: 'existing', label: '已有收入' },
          ]}
          value={sellSource}
          onChange={(val) => onChangeSellSource(val as 'new' | 'existing')}
          size="sm"
          fullWidth={true}
        />
      )}

      {dispositionMode === 'sold' && sellSource === 'existing' ? (
        <div className="space-y-2">
          {onChangeSearchQuery && (
            <PaperInput
              size="sm"
              enterKeyHint="search"
              value={searchQuery}
              onChange={(e) => onChangeSearchQuery(e.target.value)}
              placeholder="搜索备注、分类、账户、金额..."
              leftIcon={<Search className="size-3.5 text-(--ink-tertiary)" />}
              clearable={Boolean(searchQuery)}
              onClear={() => onChangeSearchQuery('')}
            />
          )}
          <div className="max-h-48 space-y-1.5 overflow-y-auto pr-0.5">
            {candidateIncomeTxs.length === 0 ? (
              <div className="py-4 text-center font-mono text-xs text-(--ink-tertiary)">
                {searchQuery ? '未找到相关收入记录' : '暂无可关联的收入记录'}
              </div>
            ) : (
              candidateIncomeTxs.map((tx) => {
                const cat = hostCategories.find((c) => c.id === tx.categoryId);
                const acct = accounts.find((a) => a.id === tx.accountId);
                const isSelected = selectedIncomeTxId === tx.id;
                return (
                  <PaperButton
                    key={tx.id}
                    type="button"
                    variant="ghost"
                    size="flush"
                    fullWidth
                    onClick={() => onSelectIncomeTxId(isSelected ? '' : tx.id)}
                    className={cn(
                      'flex h-auto items-center justify-between rounded-(--radius-sm) border p-2.5 text-left font-normal transition-colors',
                      isSelected
                        ? 'border-(--color-accent) bg-(--paper-sunken)'
                        : 'border-(--rule-hairline) bg-(--paper-sunken)/40 hover:border-(--border-strong) hover:bg-(--paper-hover)'
                    )}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2 pr-2">
                      <IconBadge
                        icon={cat?.icon || 'squares-four'}
                        size="md"
                        tone="solid"
                        surface="sheet"
                      />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-(--ink-primary)">
                          {tx.note || cat?.name || '收入'}
                        </div>
                        <div className="font-mono text-[10px] text-(--ink-tertiary)">
                          {tx.date}
                          {acct?.name ? ` · ${acct.name}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="font-mono text-xs font-semibold text-(--color-income) tabular-nums">
                        +¥{centsToYuan(tx.amount)}
                      </span>
                      {isSelected && <Check className="size-3.5 shrink-0 stroke-2 text-(--color-accent)" />}
                    </div>
                  </PaperButton>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <>
          {dispositionMode === 'sold' && (
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className="mb-1 block font-mono text-[10px] text-(--ink-tertiary)">
                  售出金额
                </label>
                <AmountInput
                  size="sm"
                  value={sellPriceYuan}
                  onChange={onChangeSellPriceYuan}
                  placeholder="0.00"
                />
              </div>

              <div>
                <label className="mb-1 block font-mono text-[10px] text-(--ink-tertiary)">
                  入账账户
                </label>
                <PaperSelect
                  size="sm"
                  value={sellAccountId}
                  onChange={(e) => onChangeSellAccountId(e.target.value)}
                >
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </PaperSelect>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <label className="mb-1 paper-field-label">
                {dateLabelMap[dispositionMode]}
              </label>
              <PaperDateField
                value={disposeDate}
                onChange={onChangeDisposeDate}
              />
            </div>

            <div>
              <label className="mb-1 block font-mono text-[10px] text-(--ink-tertiary)">
                备注
              </label>
              <PaperInput
                size="sm"
                type="text"
                value={disposeNote}
                onChange={(e) => onChangeDisposeNote(e.target.value)}
                placeholder={notePlaceholderMap[dispositionMode]}
              />
            </div>
          </div>
        </>
      )}

      <div className="flex items-center justify-end gap-2 pt-1 font-mono text-xs">
        <PaperButton variant="secondary" size="compact" onClick={onClose} disabled={isSubmittingDispose}>
          取消
        </PaperButton>
        <PaperButton
          variant={dispositionMode === 'sold' ? 'income' : 'primary'}
          size="compact"
          type="submit"
          disabled={isSubmittingDispose}
          loading={isSubmittingDispose}
        >
          确认
        </PaperButton>
      </div>
      </form>
    </PaperCard>
  );
};
