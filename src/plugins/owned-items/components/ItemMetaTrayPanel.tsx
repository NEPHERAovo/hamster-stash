import React, { useMemo } from 'react';
import { PlusIcon as Plus } from '@phosphor-icons/react';
import { getCategoryIcon, PaperButton, PaperChip, SegToggle } from '../../../plugin-sdk';
import { usePluginItemStore } from '../store/usePluginItemStore';
import { getOwnedItemExt, type Item } from '../types';
import { isItemDisposed } from '../domain/itemCalculator';

export interface ItemMetaTrayPanelProps {
  context: {
    txType: 'expense' | 'income' | 'loan';
    dateStr: string;
    ext: Record<string, unknown>;
    setExtKey: (key: string, value: unknown) => void;
  };
}

export const ItemMetaTrayPanel: React.FC<ItemMetaTrayPanelProps> = ({ context }) => {
  const items = usePluginItemStore((s) => s.items);

  const itemExt = getOwnedItemExt(context.ext);
  const selectedItemId = itemExt?.itemId;
  const isCreateNew = Boolean(itemExt?.createNewItem);
  const isTrayOpen = Boolean(itemExt?.isTrayOpen);
  const incomeRole: 'sell' | 'profit' = itemExt?.itemRole === 'profit' ? 'profit' : 'sell';

  const physicalItems = useMemo(
    () =>
      items.filter(
        (i) =>
          (!i.kind || i.kind === 'physical') &&
          (!isItemDisposed(i.status) || i.id === selectedItemId)
      ),
    [items, selectedItemId]
  );

  const subscriptionItems = useMemo(
    () =>
      items.filter(
        (i) =>
          i.kind === 'subscription' &&
          (!isItemDisposed(i.status) || i.id === selectedItemId)
      ),
    [items, selectedItemId]
  );

  if (!isTrayOpen || context.txType === 'loan') return null;

  const isIncome = context.txType === 'income';
  const hasActiveSelection = isCreateNew || Boolean(selectedItemId);

  const patchExt = (patch: Record<string, unknown>) => {
    context.setExtKey('owned-items', { ...(itemExt || {}), ...patch });
  };

  const handleClearAssociation = () => {
    patchExt({
      createNewItem: false,
      itemId: undefined,
      itemRole: undefined,
      kind: undefined,
      isTrayOpen: false,
    });
  };

  const handleToggleCreateNew = (kind: 'physical' | 'subscription' = 'physical') => {
    const nextCreateNew = !isCreateNew || itemExt?.kind !== kind;
    patchExt({
      createNewItem: nextCreateNew,
      itemId: undefined,
      itemRole: nextCreateNew ? 'buy' : undefined,
      kind: nextCreateNew ? kind : undefined,
      isTrayOpen: false,
    });
  };

  const handleSelectExistingItem = (itemId: string, kind: 'physical' | 'subscription' = 'physical') => {
    const nextRole = isIncome ? incomeRole : 'maintenance';
    if (
      selectedItemId === itemId &&
      !isCreateNew &&
      (!isIncome || itemExt?.itemRole === nextRole)
    ) {
      handleClearAssociation();
      return;
    }
    patchExt({
      createNewItem: false,
      itemId,
      itemRole: nextRole,
      kind,
      isTrayOpen: false,
    });
  };

  const handleSwitchIncomeRole = (nextRole: 'sell' | 'profit') => {
    const isSubSelected =
      Boolean(selectedItemId) && subscriptionItems.some((s) => s.id === selectedItemId);
    const shouldClearItem = nextRole === 'sell' && isSubSelected;
    patchExt({
      createNewItem: false,
      itemId: shouldClearItem ? undefined : selectedItemId,
      kind: shouldClearItem ? undefined : itemExt?.kind,
      itemRole: nextRole,
    });
  };

  const renderItemGrid = (
    list: Item[],
    kind: 'physical' | 'subscription',
    label: string,
    maxHeightClass: string,
    emptyText?: string
  ) => (
    <div className="border-t border-dotted border-(--rule-hairline)/60 pt-1">
      <div className="mb-1 font-mono text-[10px] text-(--ink-tertiary)">{label}</div>
      <div className={`grid ${maxHeightClass} grid-cols-3 gap-1 overflow-y-auto`}>
        {list.length === 0 && emptyText ? (
          <div className="col-span-3 py-1.5 text-center text-[11px] text-(--ink-tertiary)">
            {emptyText}
          </div>
        ) : (
          list.map((it) => {
            const ItemIcon = getCategoryIcon(it.icon);
            const isSelected = selectedItemId === it.id && (isIncome || !isCreateNew);
            return (
              <PaperChip
                key={it.id}
                selected={isSelected}
                variant={isIncome ? 'income' : undefined}
                leftIcon={<ItemIcon className="size-3 shrink-0 opacity-70" />}
                onClick={() => handleSelectExistingItem(it.id, kind)}
                className="w-full min-w-0 justify-start px-2"
                title={it.name}
              >
                {it.name}
              </PaperChip>
            );
          })
        )}
      </div>
    </div>
  );

  const showSubscriptionGrid =
    subscriptionItems.length > 0 && (!isIncome || incomeRole === 'profit');

  return (
    <div className="space-y-1.5 border-t border-dashed border-(--rule-hairline)/60 pt-1.5 pb-0.5 select-none">
      <div className="flex items-center justify-between gap-2 text-[11px] text-(--ink-tertiary)">
        {isIncome ? (
          <SegToggle
            options={[
              { value: 'sell', label: '售出' },
              { value: 'profit', label: '收益' },
            ]}
            value={incomeRole}
            onChange={(val) => handleSwitchIncomeRole(val as 'sell' | 'profit')}
            size="sm"
            fullWidth={false}
          />
        ) : (
          <span>关联或新建物品</span>
        )}
        {hasActiveSelection && (
          <PaperButton variant="danger-ghost" size="xs" onClick={handleClearAssociation}>
            解除关联
          </PaperButton>
        )}
      </div>

      <div className="space-y-1.5">
        {!isIncome && (
          <div className="grid grid-cols-2 gap-1.5">
            <PaperChip
              variant="income"
              selected={isCreateNew && (!itemExt?.kind || itemExt?.kind === 'physical')}
              leftIcon={<Plus className="size-3.5 shrink-0 stroke-2" />}
              onClick={() => handleToggleCreateNew('physical')}
              className="w-full min-w-0 justify-center"
            >
              记为新物品
            </PaperChip>
            <PaperChip
              variant="income"
              selected={isCreateNew && itemExt?.kind === 'subscription'}
              leftIcon={<Plus className="size-3.5 shrink-0 stroke-2" />}
              onClick={() => handleToggleCreateNew('subscription')}
              className="w-full min-w-0 justify-center"
            >
              记为新订阅
            </PaperChip>
          </div>
        )}

        {showSubscriptionGrid &&
          renderItemGrid(subscriptionItems, 'subscription', '订阅', 'max-h-24')}
        {renderItemGrid(physicalItems, 'physical', '物品', 'max-h-28', '暂无物品')}
      </div>
    </div>
  );
};
