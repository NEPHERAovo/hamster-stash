import React from 'react';
import type { Transaction } from '../../../plugin-sdk';
import { cn } from '../../../plugin-sdk';
import { getPluginItemById, usePluginItemStore } from '../store/usePluginItemStore';
import { getOwnedItemExt } from '../types';

export interface ItemRowBadgeProps {
  context: {
    transaction: Transaction;
  };
}

const LinkedItemRowBadge: React.FC<{
  itemId: string;
  itemRole?: string;
}> = React.memo(({ itemId, itemRole }) => {
  const item = usePluginItemStore((s) => getPluginItemById(s.items, itemId));

  if (!item) return null;

  const getRoleLabel = () => {
    const isSub = item.kind === 'subscription';
    if (itemRole === 'buy') return isSub ? '首订' : '购入';
    if (itemRole === 'maintenance') return isSub ? '续费' : '配件';
    if (itemRole === 'sell') return '售出';
    if (itemRole === 'profit') return '收益';
    return '物品';
  };

  const getColorClass = () => {
    if (itemRole === 'buy') return 'text-(--color-expense)';
    if (itemRole === 'sell' || itemRole === 'profit') return 'text-(--color-income)';
    return 'text-(--ink-secondary)';
  };

  const trimmed = item.name.trim();
  const truncated = trimmed.length > 6 ? `${trimmed.slice(0, 6)}…` : trimmed;

  return (
    <span className={cn('real-stamp px-1 py-0.5 text-[9px]', getColorClass())}>
      {`${getRoleLabel()}·${truncated}`}
    </span>
  );
});

export const ItemRowBadge: React.FC<ItemRowBadgeProps> = React.memo(({ context }) => {
  const extItem = getOwnedItemExt(context.transaction.ext);
  const itemId = extItem?.itemId;
  if (!itemId) return null;
  return <LinkedItemRowBadge itemId={itemId} itemRole={extItem.itemRole} />;
});
