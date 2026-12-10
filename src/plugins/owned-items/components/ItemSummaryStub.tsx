import React from 'react';
import { centsToYuan, cn, IconBadge, PaperSummaryCard } from '../../../plugin-sdk';
import { isItemDisposed } from '../domain/itemCalculator';
import type { Item, ItemMetrics, ItemStatus } from '../types';

export interface ItemSummaryStubProps {
  item: Item;
  isSub: boolean;
  metrics: ItemMetrics;
  transactionCount: number;
}

function getPhysicalStatusLabel(status: ItemStatus): string {
  if (status === 'idle') return '闲置';
  if (status === 'sold') return '已出';
  if (status === 'scrapped') return '报废';
  if (status === 'gifted') return '已赠';
  return '在用';
}

function resolveStatusLabel(isSub: boolean, disposed: boolean, status: ItemStatus): string {
  if (isSub) {
    return disposed ? '已退' : '在订';
  }
  return getPhysicalStatusLabel(status);
}

function resolveStampColorClass(disposed: boolean, status: ItemStatus): string {
  if (disposed) return 'text-(--ink-tertiary)';
  if (status === 'idle') return 'text-(--ink-secondary)';
  return 'text-(--color-income)';
}

function formatCycle(cycle?: string): string {
  switch (cycle) {
    case 'monthly':
      return '按月';
    case 'yearly':
      return '按年';
    case 'quarterly':
      return '按季';
    case 'weekly':
      return '按周';
    default:
      return '';
  }
}

export const ItemSummaryStub: React.FC<ItemSummaryStubProps> = ({
  item,
  isSub,
  metrics,
  transactionCount,
}) => {
  const disposed = isItemDisposed(item.status);
  const statusLabel = resolveStatusLabel(isSub, disposed, item.status);
  const stampColorClass = resolveStampColorClass(disposed, item.status);
  let dateRangeText = `${item.buyDate} 购入`;
  let holdingText = `已用 ${metrics.holdingDays} 天`;
  if (item.endDate) {
    dateRangeText = `${item.buyDate} 至 ${item.endDate}`;
    holdingText = `共 ${metrics.holdingDays} 天`;
  } else if (isSub) {
    dateRangeText = `${item.buyDate} 起订`;
    holdingText = `已订 ${metrics.holdingDays} 天`;
  }

  return (
    <PaperSummaryCard className="pb-4">
      <div className="space-y-3.5 p-4 pt-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <IconBadge icon={item.icon} size="lg" tone="solid" elevated />
            <div>
              <h2 className="text-base leading-snug font-bold text-(--ink-solid)">
                {item.name}
              </h2>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 font-mono text-[10px] text-(--ink-tertiary)">
                <span>{dateRangeText}</span>
                <span>{holdingText}</span>
                {isSub && !disposed && item.nextRenewalDate && (
                  <span>下期 {item.nextRenewalDate}</span>
                )}
              </div>
            </div>
          </div>

          <div>
            <span className={cn('real-stamp text-[9px] select-none', stampColorClass)}>
              <span>{statusLabel}</span>
            </span>
          </div>
        </div>

        <div className="border-t border-dashed border-(--rule-hairline) pt-2">
          <div className="font-mono text-[10px] text-(--ink-tertiary)">日均成本</div>
          <div className="mt-0.5 flex items-baseline gap-1">
            <span className="font-mono text-3xl font-bold tracking-tight text-(--color-accent) tabular-nums sm:text-4xl">
              ¥{centsToYuan(metrics.dailyCost)}
            </span>
            <span className="font-mono text-xs text-(--ink-tertiary)">/天</span>
          </div>
        </div>

        <div className="grid grid-cols-4 gap-2 border-t border-dashed border-(--rule-hairline) pt-2 text-center">
          <div>
            <div className="font-mono text-[9px] text-(--ink-tertiary)">
              {isSub ? '累计支出' : '累计投入'}
            </div>
            <div className="mt-0.5 font-mono text-xs font-bold text-(--ink-solid) tabular-nums">
              ¥{centsToYuan(metrics.grossCost)}
            </div>
          </div>

          {isSub ? (
            <div>
              <div className="font-mono text-[9px] text-(--ink-tertiary)">续费周期</div>
              <div className="mt-0.5 font-mono text-xs font-bold text-(--ink-primary)">
                {formatCycle(item.billingCycle) || '按月'}
              </div>
            </div>
          ) : (
            <div>
              <div className="font-mono text-[9px] text-(--ink-tertiary)">回款收益</div>
              <div
                className={cn(
                  'mt-0.5 font-mono text-xs font-bold tabular-nums',
                  metrics.recoveredAmount > 0 ? 'text-(--color-income)' : 'text-(--ink-tertiary)'
                )}
              >
                {metrics.recoveredAmount > 0 ? `¥${centsToYuan(metrics.recoveredAmount)}` : '-'}
              </div>
            </div>
          )}

          {isSub ? (
            <div>
              <div className="font-mono text-[9px] text-(--ink-tertiary)">续费金额</div>
              <div className="mt-0.5 font-mono text-xs font-bold text-(--ink-solid) tabular-nums">
                {item.renewalAmountCents ? `¥${centsToYuan(item.renewalAmountCents)}` : '-'}
              </div>
            </div>
          ) : (
            <div>
              <div className="font-mono text-[9px] text-(--ink-tertiary)">净支出</div>
              <div className="mt-0.5 font-mono text-xs font-bold text-(--ink-solid) tabular-nums">
                ¥{centsToYuan(metrics.netCost)}
              </div>
            </div>
          )}

          {isSub ? (
            <div>
              <div className="font-mono text-[9px] text-(--ink-tertiary)">扣费笔数</div>
              <div className="mt-0.5 font-mono text-xs font-bold text-(--ink-solid) tabular-nums">
                {transactionCount}笔
              </div>
            </div>
          ) : (
            <div>
              <div className="font-mono text-[9px] text-(--ink-tertiary)">保值率</div>
              <div
                className={cn(
                  'mt-0.5 font-mono text-xs font-bold tabular-nums',
                  metrics.recoveredAmount > 0 && metrics.retentionRate !== null
                    ? 'text-(--color-income)'
                    : 'text-(--ink-tertiary)'
                )}
              >
                {metrics.recoveredAmount > 0 && metrics.retentionRate !== null
                  ? `${metrics.retentionRate}%`
                  : '-'}
              </div>
            </div>
          )}
        </div>

        {item.note && (
          <div className="border-(--rule-hairline)/70 pt-2 text-[11px] text-(--ink-secondary) italic rule-dashed-t">
            “{item.note}”
          </div>
        )}
      </div>
    </PaperSummaryCard>
  );
};
