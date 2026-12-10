import React from 'react';
import {
  ArrowRightIcon as ArrowRight,
  PushPinIcon as PushPin,
} from '@phosphor-icons/react';
import { parseLocalDate } from '../../../utils/date';
import { cn } from '../../../utils/cn';
import type { DateRangeValue } from '../PaperDatePickerModal';

export type RangeSelectionStage = 'auto-start' | 'auto-end' | 'pin-start' | 'pin-end';

export interface RangeSummaryBarProps {
  range: DateRangeValue;
  stage: RangeSelectionStage;
  onToggleEndpoint: (endpoint: 'start' | 'end') => void;
}

export const RangeSummaryBar: React.FC<RangeSummaryBarProps> = ({
  range,
  stage,
  onToggleEndpoint,
}) => {
  const startDate = range.start ? parseLocalDate(range.start) : null;
  const endDate = range.end ? parseLocalDate(range.end) : null;
  const dayCount =
    startDate?.isValid() && endDate?.isValid()
      ? Math.max(1, endDate.diff(startDate, 'day') + 1)
      : 0;

  const isStartPinned = stage === 'pin-start';
  const isEndPinned = stage === 'pin-end';
  const isEndPending = stage === 'auto-end';

  const getSlotClass = (pinned: boolean, pending: boolean) =>
    cn(
      'flex min-w-0 cursor-pointer flex-col rounded-(--radius-sm) border px-2.5 py-1.5 text-left transition-colors',
      pinned && 'border-(--color-accent) bg-(--color-accent-bg) text-(--ink-solid)',
      !pinned &&
        pending &&
        'border-dashed border-(--color-accent) bg-(--color-accent-bg)/35 text-(--ink-solid)',
      !pinned &&
        !pending &&
        'border-(--rule-hairline) bg-(--paper-sunken)/60 text-(--ink-primary) hover:border-(--border-strong) hover:bg-(--paper-sunken)'
    );

  return (
    <div className="mt-3 border-t border-dashed border-(--rule-hairline)/60 pt-2.5">
      <div className="mb-1.5 flex items-center justify-between font-mono text-[11px] text-(--ink-tertiary)">
        <span>已选区间</span>
        {dayCount > 0 && <span className="tabular-nums">共 {dayCount} 天</span>}
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5">
        <button
          type="button"
          aria-pressed={isStartPinned}
          data-pinned={isStartPinned ? 'true' : 'false'}
          onClick={() => onToggleEndpoint('start')}
          className={getSlotClass(isStartPinned, false)}
        >
          <span className="flex w-full items-center justify-between font-mono text-[10px] leading-none text-(--ink-tertiary)">
            <span className={cn(isStartPinned && 'font-semibold text-(--color-accent)')}>开始</span>
            <PushPin
              weight={isStartPinned ? 'fill' : 'regular'}
              className={cn(
                'size-3 shrink-0',
                isStartPinned ? 'text-(--color-accent)' : 'text-(--ink-faint)'
              )}
              aria-hidden="true"
            />
          </span>
          <span className="mt-1 truncate font-mono text-xs font-semibold tabular-nums">
            {range.start || '----'}
          </span>
        </button>

        <ArrowRight className="size-3.5 shrink-0 text-(--ink-tertiary)" aria-hidden="true" />

        <button
          type="button"
          aria-pressed={isEndPinned}
          data-pinned={isEndPinned ? 'true' : 'false'}
          data-pending={isEndPending ? 'true' : 'false'}
          onClick={() => onToggleEndpoint('end')}
          className={getSlotClass(isEndPinned, isEndPending)}
        >
          <span className="flex w-full items-center justify-between font-mono text-[10px] leading-none text-(--ink-tertiary)">
            <span
              className={cn(
                isEndPinned && 'font-semibold text-(--color-accent)',
                isEndPending && 'font-semibold text-(--color-accent)'
              )}
            >
              结束
            </span>
            {isEndPending ? (
              <span className="font-mono text-[9px] font-semibold text-(--color-accent)">待选</span>
            ) : (
              <PushPin
                weight={isEndPinned ? 'fill' : 'regular'}
                className={cn(
                  'size-3 shrink-0',
                  isEndPinned ? 'text-(--color-accent)' : 'text-(--ink-faint)'
                )}
                aria-hidden="true"
              />
            )}
          </span>
          <span
            className={cn(
              'mt-1 truncate font-mono text-xs font-semibold tabular-nums',
              isEndPending && 'text-(--ink-tertiary)'
            )}
          >
            {range.end || '----'}
          </span>
        </button>
      </div>
    </div>
  );
};
