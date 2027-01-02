import React from 'react';
import {
  CaretLeftIcon as ChevronLeft,
  CaretRightIcon as ChevronRight,
  CaretDownIcon,
} from '@phosphor-icons/react';
import { PaperButton } from '../ui/PaperButton';
import { PaperIconButton } from '../ui/PaperIconButton';
import { cn } from '../../utils/cn';

export interface StatsPeriodBarProps {
  transitionKey: string;
  paperPeriodTitle: string;
  modernPeriodTitle: string;
  weekBadge: string | null;
  periodTitleAnim: string;
  isCurrentPeriod: boolean;
  currentPeriodLabel: string;
  onPrev: () => void;
  onNext: () => void;
  onJumpCurrent: () => void;
  onOpenDatePicker: () => void;
}

export const StatsPeriodBar: React.FC<StatsPeriodBarProps> = ({
  transitionKey,
  paperPeriodTitle,
  modernPeriodTitle,
  weekBadge,
  periodTitleAnim,
  isCurrentPeriod,
  currentPeriodLabel,
  onPrev,
  onNext,
  onJumpCurrent,
  onOpenDatePicker,
}) => (
  <div className="stats-period-bar tab-header-enter flex shrink-0 items-center justify-between border-b border-(--rule-hairline)/60 bg-(--paper-base) px-4 py-1.5 select-none">
    <PaperIconButton
      icon={ChevronLeft}
      onClick={onPrev}
      title="上一期"
      aria-label="上一期"
    />

    <PaperButton
      variant="ghost"
      size="sm"
      onClick={onOpenDatePicker}
      className="group h-auto max-w-[calc(100%-88px)] min-w-0 gap-1.5 border-0 px-2.5 py-1 leading-snug font-normal hover:bg-(--paper-sunken)/70"
      title="点击选择日期"
    >
      <span
        key={transitionKey}
        className={cn('inline-flex min-w-0 items-center gap-1.5', periodTitleAnim)}
      >
        <span className="truncate font-serif text-lg leading-snug tracking-tight text-(--ink-solid) not-italic sm:text-xl">
          {paperPeriodTitle === modernPeriodTitle ? (
            paperPeriodTitle
          ) : (
            <>
              <span className="skin-paper-only">{paperPeriodTitle}</span>
              <span className="skin-modern-only">{modernPeriodTitle}</span>
            </>
          )}
        </span>
        {weekBadge && (
          <span className="shrink-0 rounded-(--badge-radius) bg-(--paper-sunken) px-1.5 py-0.5 font-mono text-[10px] text-(--ink-secondary)">
            {weekBadge}
          </span>
        )}
      </span>
      <CaretDownIcon className="size-3.5 shrink-0 text-(--ink-tertiary) transition-transform group-hover:text-(--ink-primary)" />
    </PaperButton>

    <div className="flex shrink-0 items-center gap-1.5">
      {!isCurrentPeriod && (
        <PaperButton
          type="button"
          variant="secondary"
          size="compact"
          onClick={onJumpCurrent}
          title={`回到${currentPeriodLabel}`}
        >
          {currentPeriodLabel}
        </PaperButton>
      )}
      <PaperIconButton
        icon={ChevronRight}
        onClick={onNext}
        title="下一期"
        aria-label="下一期"
      />
    </div>
  </div>
);
