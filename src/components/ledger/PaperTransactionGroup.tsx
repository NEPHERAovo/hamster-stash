import React from 'react';
import {
  computeDayFlowDisplay,
  renderDayTransactionItems,
  type SkinTransactionGroupProps,
} from './dayGroupHelpers';
import { cn } from '../../utils/cn';
import { parseLocalDate } from '../../utils/date';

const dayNames = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

export const PaperTransactionGroup: React.FC<SkinTransactionGroupProps> = (props) => {
  const { visibleDates, groups, offsetMap, acctMap, contained = false, isSearching = false } = props;

  return (
    <>
      {visibleDates.map((date) => {
        const txList = groups[date] || [];
        const { dayNet, hasPostedFlow, formatted } = computeDayFlowDisplay(txList, acctMap, offsetMap);
        const d = parseLocalDate(date);
        const dayCode = !d.isValid() ? date : `${d.format('DD')} ${dayNames[d.day()]}`;
        let dayNum = dayCode.slice(0, 2);
        let dayWeek = dayCode.slice(3);
        if (isSearching) {
          dayNum = d.isValid() ? d.format('YYYY.MM.DD') : date;
          dayWeek = d.isValid() ? dayNames[d.day()] : '';
        }

        return (
          <div
            key={date}
            className={cn(
              'ledger-day-card',
              contained ? 'mx-0' : 'mx-4',
              'mb-3.5 overflow-hidden rounded-[2px] border border-(--rule-hairline) bg-(--paper-sheet) shadow-[0_1px_2px_rgba(0,0,0,0.02)] select-none dark:shadow-[0_1px_4px_rgba(0,0,0,0.12)]'
            )}
          >
            <div className="day-divider flex items-baseline justify-between border-b border-dashed border-(--rule-hairline) bg-(--paper-sunken)/30 px-3.5 py-2.5 select-none">
              <div className="flex items-baseline gap-1.5 font-mono">
                <span className="text-sm leading-none font-bold text-(--ink-solid)">{dayNum}</span>
                <span className="text-[10px] leading-none font-semibold tracking-wider text-(--ink-tertiary) uppercase">
                  {dayWeek}
                </span>
                <span className="text-[10px] text-(--ink-faint)">{txList.length}笔</span>
              </div>
              {hasPostedFlow && (
                <span
                  className={cn(
                    'shrink-0 font-mono text-[11px] font-semibold tabular-nums',
                    dayNet > 0 ? 'text-(--color-income)' : 'text-(--ink-tertiary)'
                  )}
                >
                  {formatted}
                </span>
              )}
            </div>
            <div>{renderDayTransactionItems(txList, props)}</div>
          </div>
        );
      })}
    </>
  );
};

export default PaperTransactionGroup;
