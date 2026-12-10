import React from 'react';
import {
  CaretDownIcon as CaretDown,
  CaretLeftIcon as ChevronLeft,
  CaretRightIcon as ChevronRight,
} from '@phosphor-icons/react';
import { PaperIconButton } from '../ui/PaperIconButton';
import { PaperButton } from '../ui/PaperButton';
import { useThemeStore } from '../../stores/useThemeStore';
import { cn } from '../../utils/cn';

export interface PageHeaderProps {
  title: string;
  modernTitle?: string;
  subtitle?: string;
  metaPill?: string;
  leftAction?: React.ReactNode;
  rightAction?: React.ReactNode;
  showMonthStep?: boolean;
  onPrevMonth?: () => void;
  onNextMonth?: () => void;
  showBackToToday?: boolean;
  onBackToToday?: () => void;
  titleTransitionKey?: string;
  titleTransitionDirection?: 'prev' | 'next' | null;
  onTitleClick?: () => void;
  titleActionLabel?: string;
  centerTitle?: boolean;
  onDoubleClick?: (e: React.MouseEvent<HTMLElement>) => void;
  className?: string;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  modernTitle,
  subtitle,
  metaPill,
  leftAction,
  rightAction,
  showMonthStep = false,
  onPrevMonth,
  onNextMonth,
  showBackToToday = false,
  onBackToToday,
  titleTransitionKey,
  titleTransitionDirection = null,
  onTitleClick,
  titleActionLabel,
  centerTitle = false,
  onDoubleClick,
  className,
}) => {
  const uiStyle = useThemeStore((s) => s.uiStyle);
  const resolvedTitle = uiStyle === 'modern' && modernTitle ? modernTitle : title;
  const lastTapRef = React.useRef(0);
  let titleAnimClass = '';
  if (titleTransitionDirection === 'next') {
    titleAnimClass = 'period-title-next';
  } else if (titleTransitionDirection === 'prev') {
    titleAnimClass = 'period-title-prev';
  }

  const handleDoubleClick = (e: React.MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, select')) return;
    onDoubleClick?.(e);
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, select')) return;
    const now = performance.now();
    if (now - lastTapRef.current < 300) {
      onDoubleClick?.(e as unknown as React.MouseEvent<HTMLElement>);
      lastTapRef.current = 0;
    } else {
      lastTapRef.current = now;
    }
  };

  return (
    <header
      onDoubleClick={handleDoubleClick}
      onTouchEnd={handleTouchEnd}
      className={cn(
        'sticky top-0 z-40 box-border flex min-h-[calc(3rem+var(--safe-top))] items-center justify-between gap-2 pt-[calc(0.25rem+var(--safe-top))] pb-1 select-none',
        leftAction || centerTitle ? 'px-2 sm:px-3' : 'px-4',
        'page-header-bar border-b border-(--rule-hairline) bg-(--paper-base)',
        className
      )}
    >
      {centerTitle ? (
        <div className="relative flex min-h-10 w-full items-center justify-between">
          <div className="relative z-10 flex items-center justify-start">
            {leftAction}
          </div>
          <div className="pointer-events-none absolute top-1/2 left-1/2 max-w-[calc(100%-8.5rem)] -translate-1/2 px-2 text-center">
            {metaPill && (
              <div className="mb-0.5 justify-center font-mono text-[9px] tracking-wider text-(--ink-tertiary) uppercase">
                <span>{metaPill}</span>
              </div>
            )}
            <h1 className="truncate text-lg leading-snug font-semibold text-(--ink-solid) sm:text-xl">
              {resolvedTitle}
            </h1>
            {subtitle && (
              <p className="mt-0.5 font-mono text-[10px] text-(--ink-tertiary)">{subtitle}</p>
            )}
          </div>
          <div className="relative z-10 flex items-center justify-end text-(--ink-secondary)">
            {rightAction}
          </div>
        </div>
      ) : (
        <>
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            {leftAction}
            <div className="min-w-0 flex-1">
              {metaPill && (
                <div className="mb-0.5 font-mono text-[9px] tracking-wider text-(--ink-tertiary) uppercase">
                  <span>{metaPill}</span>
                </div>
              )}
              <h1 className="truncate font-serif text-2xl leading-snug tracking-tight text-(--ink-solid) not-italic sm:text-[28px]">
                {onTitleClick ? (
                  <PaperButton
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={onTitleClick}
                    title={titleActionLabel}
                    aria-label={titleActionLabel ? `${resolvedTitle}，${titleActionLabel}` : resolvedTitle}
                    className="h-auto max-w-full gap-1 border-0 p-0 font-serif text-2xl leading-snug font-normal tracking-tight text-(--ink-solid) not-italic hover:bg-transparent hover:opacity-75 active:opacity-60 sm:text-[28px]"
                  >
                    <span key={titleTransitionKey ?? resolvedTitle} className={cn('inline-block truncate', titleAnimClass)}>
                      {resolvedTitle}
                    </span>
                    <CaretDown className="size-4 shrink-0 text-(--ink-tertiary)" weight="bold" />
                  </PaperButton>
                ) : (
                  <span key={titleTransitionKey ?? resolvedTitle} className={cn('inline-block truncate', titleAnimClass)}>
                    {resolvedTitle}
                  </span>
                )}
              </h1>
              {subtitle && (
                <p className="mt-0.5 truncate font-mono text-[10px] text-(--ink-tertiary)">{subtitle}</p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {showMonthStep && (
              <>
                {showBackToToday && onBackToToday && (
                  <PaperButton
                    variant="secondary"
                    size="compact"
                    onClick={onBackToToday}
                    title="回到本月"
                  >
                    本月
                  </PaperButton>
                )}
                <PaperIconButton
                  icon={ChevronLeft}
                  onClick={onPrevMonth}
                  title="上个月"
                  aria-label="上个月"
                />
                <PaperIconButton
                  icon={ChevronRight}
                  onClick={onNextMonth}
                  title="下个月"
                  aria-label="下个月"
                />
              </>
            )}
            {rightAction}
          </div>
        </>
      )}
    </header>
  );
};

export default PageHeader;
