import React from 'react';
import {
  computeDayFlowDisplay,
  renderDayTransactionItems,
  type SkinTransactionGroupProps,
} from './dayGroupHelpers';
import { cn } from '../../utils/cn';
import { parseLocalDate } from '../../utils/date';

const dayNames = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export const ModernTransactionGroup: React.FC<SkinTransactionGroupProps> = (props) => {
  const { visibleDates, groups, offsetMap, acctMap, contained = false, isSearching = false } = props;

  return (
    <>
      {visibleDates.map((date) => {
        const txList = groups[date] || [];
        const { dayNet, hasPostedFlow, formatted } = computeDayFlowDisplay(txList, acctMap, offsetMap);
        const d = parseLocalDate(date);
        let dayNum = date;
        if (d.isValid()) {
          dayNum = isSearching ? d.format('YYYY年M月D日') : `${d.format('DD')}日`;
        }
        const dayWeek = d.isValid() ? dayNames[d.day()] || '' : '';

        return (
          <div key={date} className={cn('ledger-day-card', contained ? 'mx-0' : 'mx-4', 'mb-4 select-none')}>
            <div className="day-divider flex items-center justify-between px-1 pb-1.5 text-xs text-(--ink-secondary)">
              <div className="flex items-center gap-1.5 font-sans font-semibold">
                <span className="text-[13px] font-bold text-(--ink-primary)">{dayNum}</span>
                <span className="text-xs text-(--ink-tertiary)">{dayWeek}</span>
                <span className="text-[11px] text-(--ink-tertiary)">{txList.length}笔</span>
              </div>
              {hasPostedFlow && (
                <span
                  className={cn(
                    'shrink-0 font-mono text-xs font-semibold tabular-nums',
                    dayNet > 0 ? 'text-(--color-income)' : 'text-(--ink-tertiary)'
                  )}
                >
                  {formatted}
                </span>
              )}
            </div>

            <div className="overflow-hidden rounded-(--surface-card-radius) border-none bg-(--paper-sheet)">
              {renderDayTransactionItems(txList, props)}
            </div>
          </div>
        );
      })}
    </>
  );
};

export default ModernTransactionGroup;
