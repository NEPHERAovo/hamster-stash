import React, { useState } from 'react';
import { CalendarBlankIcon as CalendarBlank, XIcon as X } from '@phosphor-icons/react';
import { cn } from '../../utils/cn';
import { PaperButton, type PaperButtonProps } from './PaperButton';
import {
  PaperDatePickerModal,
  type DateRangeValue,
} from './PaperDatePickerModal';

export interface PaperDateFieldBaseProps {
  placeholder?: string;
  displayText?: string;
  title?: string;
  minDate?: string;
  maxDate?: string;
  size?: PaperButtonProps['size'];
  variant?: 'sunken' | 'secondary';
  iconPosition?: 'left' | 'right';
  clearable?: boolean;
  onClear?: () => void;
  className?: string;
  disabled?: boolean;
  'aria-label'?: string;
}

export type PaperDateFieldProps =
  | (PaperDateFieldBaseProps & {
      mode?: 'date' | 'datetime';
      value: string;
      onChange: (value: string) => void;
      rangeValue?: never;
      onRangeChange?: never;
    })
  | (PaperDateFieldBaseProps & {
      mode: 'range';
      rangeValue: DateRangeValue;
      onRangeChange: (range: DateRangeValue) => void;
      value?: never;
      onChange?: never;
    });

export const PaperDateField: React.FC<PaperDateFieldProps> = (props) => {
  const {
    placeholder = '选择日期',
    displayText,
    title,
    minDate,
    maxDate,
    size = 'sm',
    variant = 'sunken',
    iconPosition = 'left',
    clearable = false,
    onClear,
    className,
    disabled = false,
  } = props;
  const ariaLabel = props['aria-label'];
  const [isOpen, setIsOpen] = useState(false);

  const iconClass = cn(
    'shrink-0 text-(--ink-tertiary)',
    size === 'sm' ? 'size-3' : 'size-4'
  );
  const iconNode = <CalendarBlank className={iconClass} />;

  const isEmpty =
    props.mode === 'range'
      ? !props.rangeValue.start && !props.rangeValue.end
      : !props.value;

  let resolvedText = displayText;
  if (resolvedText === undefined) {
    if (props.mode === 'range') {
      resolvedText = isEmpty
        ? placeholder
        : `${props.rangeValue.start || '----'} 至 ${props.rangeValue.end || '----'}`;
    } else {
      resolvedText = props.value || placeholder;
    }
  }

  const showClear = clearable && !isEmpty && !disabled && Boolean(onClear);

  const triggerButton = (
    <PaperButton
      type="button"
      variant={variant}
      size={size}
      fullWidth
      disabled={disabled}
      aria-label={ariaLabel}
      onClick={() => setIsOpen(true)}
      leftIcon={iconPosition === 'left' ? iconNode : undefined}
      rightIcon={iconPosition === 'right' ? iconNode : undefined}
      className={cn(
        iconPosition === 'right' ? 'justify-between font-normal' : 'justify-start gap-2',
        variant === 'sunken' && 'border-(--rule-hairline) px-2.5 hover:border-(--border-strong)',
        showClear && 'pr-7',
        'font-mono text-xs',
        isEmpty && displayText === undefined ? 'text-(--ink-tertiary)' : 'text-(--ink-primary)',
        className
      )}
    >
      <span className="truncate">{resolvedText}</span>
    </PaperButton>
  );

  return (
    <>
      {showClear ? (
        <div className="relative w-full">
          {triggerButton}
          <button
            type="button"
            aria-label="清除日期"
            onClick={onClear}
            className="paper-icon-btn absolute top-1/2 right-1.5 flex size-5 -translate-y-1/2 items-center justify-center rounded-full text-(--ink-tertiary) hover:bg-(--paper-hover) hover:text-(--ink-primary)"
          >
            <X className="size-3 stroke-2" />
          </button>
        </div>
      ) : (
        triggerButton
      )}

      {props.mode === 'range' ? (
        <PaperDatePickerModal
          isOpen={isOpen}
          onClose={() => setIsOpen(false)}
          mode="range"
          title={title}
          minDate={minDate}
          maxDate={maxDate}
          rangeValue={props.rangeValue}
          onRangeChange={props.onRangeChange}
        />
      ) : (
        <PaperDatePickerModal
          isOpen={isOpen}
          onClose={() => setIsOpen(false)}
          mode={props.mode ?? 'date'}
          title={title}
          minDate={minDate}
          maxDate={maxDate}
          value={props.value}
          onChange={props.onChange}
        />
      )}
    </>
  );
};

export default PaperDateField;
