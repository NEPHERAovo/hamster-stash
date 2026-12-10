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

export interface ItemBillPanelProps {
  isSub: boolean;
  hasBuyBill: boolean;
  billRole: 'buy' | 'maintenance' | 'profit';
  onChangeBillRole: (role: 'buy' | 'maintenance' | 'profit') => void;
  billSource: 'existing' | 'new';
  onChangeBillSource: (source: 'existing' | 'new') => void;
  searchBillQuery: string;
  onChangeSearchBillQuery: (query: string) => void;
  selectedBillId: string;
  onSelectBillId: (id: string) => void;
  candidateExpenses: Transaction[];
  candidateIncomeTxs: Transaction[];
  accounts: Account[];
  hostCategories: Category[];
  billPriceYuan: string;
  onChangeBillPriceYuan: (val: string) => void;
  billAccountId: string;
  onChangeBillAccountId: (id: string) => void;
  billDate: string;
  onChangeBillDate: (date: string) => void;
  billNote: string;
  onChangeBillNote: (note: string) => void;
  isSubmittingBill: boolean;
  onLinkTransaction: (tx: Transaction) => void;
  onSubmitNewBill: (e: React.FormEvent) => void;
  onClose: () => void;
}

export const ItemBillPanel: React.FC<ItemBillPanelProps> = ({
  isSub,
  hasBuyBill,
  billRole,
  onChangeBillRole,
  billSource,
  onChangeBillSource,
  searchBillQuery,
  onChangeSearchBillQuery,
  selectedBillId,
  onSelectBillId,
  candidateExpenses,
  candidateIncomeTxs,
  accounts,
  hostCategories,
  billPriceYuan,
  onChangeBillPriceYuan,
  billAccountId,
  onChangeBillAccountId,
  billDate,
  onChangeBillDate,
  billNote,
  onChangeBillNote,
  isSubmittingBill,
  onLinkTransaction,
  onSubmitNewBill,
  onClose,
}) => {
  const isProfitRole = !isSub && billRole === 'profit';
  const activeCandidates = isProfitRole ? candidateIncomeTxs : candidateExpenses;
  const selectedTx = activeCandidates.find((t) => t.id === selectedBillId);
  const roleOptions = hasBuyBill
    ? [
        { value: 'maintenance', label: '支出' },
        { value: 'profit', label: '收益' },
      ]
    : [
        { value: 'buy', label: '购入' },
        { value: 'maintenance', label: '支出' },
        { value: 'profit', label: '收益' },
      ];

  return (
    <PaperCard variant="elevated" rounded="md" padding="none" className="space-y-3 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold text-(--ink-solid)">
          {isSub ? '续费记录' : '关联账单'}
        </div>
        {!isSub && (
          <SegToggle
            options={roleOptions}
            value={billRole}
            onChange={(val) => {
              onChangeBillRole(val as 'buy' | 'maintenance' | 'profit');
              onChangeSearchBillQuery('');
            }}
            size="sm"
            fullWidth={false}
          />
        )}
      </div>

      <SegToggle
        options={[
          { value: 'existing', label: '选已有账单' },
          { value: 'new', label: isSub ? '记新续费' : '记新账单' },
        ]}
        value={billSource}
        onChange={(val) => onChangeBillSource(val as 'existing' | 'new')}
        size="sm"
        fullWidth={true}
      />

      {billSource === 'existing' ? (
        <div className="space-y-2">
          <PaperInput
            size="sm"
            enterKeyHint="search"
            value={searchBillQuery}
            onChange={(e) => onChangeSearchBillQuery(e.target.value)}
            placeholder="搜索备注、分类、账户、金额..."
            leftIcon={<Search className="size-3.5 text-(--ink-tertiary)" />}
            clearable={Boolean(searchBillQuery)}
            onClear={() => onChangeSearchBillQuery('')}
          />

          <div className="max-h-56 space-y-1.5 overflow-y-auto pr-0.5">
            {activeCandidates.length === 0 ? (
              <div className="py-6 text-center font-mono text-xs text-(--ink-tertiary)">
                {searchBillQuery ? '未找到相关账单' : '暂无可选账单'}
              </div>
            ) : (
              activeCandidates.map((tx) => {
                const cat = hostCategories.find((c) => c.id === tx.categoryId);
                const acct = accounts.find((a) => a.id === tx.accountId);
                const isInc = tx.type === 'income';
                const isSelected = selectedBillId === tx.id;
                return (
                  <PaperButton
                    key={tx.id}
                    type="button"
                    variant="ghost"
                    size="flush"
                    fullWidth
                    onClick={() => onSelectBillId(isSelected ? '' : tx.id)}
                    className={cn(
                      'flex h-auto items-center justify-between rounded-(--radius-sm) border p-2.5 text-left font-normal transition-colors',
                      isSelected
                        ? 'border-(--color-accent) bg-(--paper-sunken)'
                        : 'border-(--rule-hairline) bg-(--paper-sunken)/40 hover:border-(--border-strong) hover:bg-(--paper-hover)'
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2 pr-2">
                      <IconBadge
                        icon={cat?.icon || 'squares-four'}
                        size="md"
                        tone="solid"
                        surface="sheet"
                      />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-(--ink-solid)">
                          {tx.note || cat?.name || (isInc ? '收入' : '支出')}
                        </div>
                        <div className="font-mono text-[10px] text-(--ink-tertiary)">
                          {tx.date} · {acct?.name || '账户'}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span
                        className={cn(
                          'font-mono text-xs font-bold tabular-nums',
                          isInc ? 'text-(--color-income)' : 'text-(--ink-solid)'
                        )}
                      >
                        {isInc ? `+¥${centsToYuan(tx.amount)}` : `-¥${centsToYuan(tx.amount)}`}
                      </span>
                      {isSelected && <Check className="size-3.5 shrink-0 stroke-2 text-(--color-accent)" />}
                    </div>
                  </PaperButton>
                );
              })
            )}
          </div>

          <div className="flex items-center justify-between gap-2 pt-1 font-mono text-[10px] text-(--ink-tertiary)">
            <span className="truncate">
              {searchBillQuery
                ? `搜索结果 ${activeCandidates.length} 笔`
                : `最近 ${activeCandidates.length} 笔未关联${isProfitRole ? '收入' : '支出'}`}
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              <PaperButton variant="secondary" size="xs" onClick={onClose} disabled={isSubmittingBill}>
                取消
              </PaperButton>
              <PaperButton
                variant={isProfitRole ? 'income' : 'primary'}
                size="xs"
                disabled={!selectedTx || isSubmittingBill}
                loading={isSubmittingBill}
                onClick={() => {
                  if (selectedTx) onLinkTransaction(selectedTx);
                }}
              >
                确认关联
              </PaperButton>
            </div>
          </div>
        </div>
      ) : (
        <form onSubmit={onSubmitNewBill} className="space-y-3">
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <label className="mb-1 block font-mono text-[10px] text-(--ink-tertiary)">
                {isProfitRole ? '收益金额' : '支出金额'}
              </label>
              <AmountInput
                size="sm"
                value={billPriceYuan}
                onChange={onChangeBillPriceYuan}
                placeholder="0.00"
              />
            </div>

            <div>
              <label className="mb-1 block font-mono text-[10px] text-(--ink-tertiary)">
                {isProfitRole ? '入账账户' : '支付账户'}
              </label>
              <PaperSelect
                size="sm"
                value={billAccountId}
                onChange={(e) => onChangeBillAccountId(e.target.value)}
              >
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </PaperSelect>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <label className="mb-1 paper-field-label">
                记账日期
              </label>
              <PaperDateField
                value={billDate}
                onChange={onChangeBillDate}
              />
            </div>

            <div>
              <label className="mb-1 block font-mono text-[10px] text-(--ink-tertiary)">
                备注
              </label>
              <PaperInput
                size="sm"
                type="text"
                value={billNote}
                onChange={(e) => onChangeBillNote(e.target.value)}
                placeholder={isProfitRole ? '输入收益备注' : '输入支出备注'}
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1 font-mono text-xs">
            <PaperButton variant="secondary" size="compact" onClick={onClose} disabled={isSubmittingBill}>
              取消
            </PaperButton>
            <PaperButton
              variant={isProfitRole ? 'income' : 'primary'}
              size="compact"
              type="submit"
              disabled={isSubmittingBill}
              loading={isSubmittingBill}
            >
              确认记录
            </PaperButton>
          </div>
        </form>
      )}
    </PaperCard>
  );
};
