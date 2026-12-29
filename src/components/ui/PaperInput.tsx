import React from 'react';
import { XIcon as X } from '@phosphor-icons/react';
import { cn } from '../../utils/cn';

export interface PaperInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> {
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  clearable?: boolean;
  onClear?: () => void;
  variant?: 'sunken' | 'surface' | 'ghost';
  size?: 'sm' | 'md';
  inputClassName?: string;
}

export const PaperInput = React.forwardRef<HTMLInputElement, PaperInputProps>(
  (
    {
      className,
      inputClassName,
      leftIcon,
      rightIcon,
      clearable = false,
      onClear,
      variant = 'sunken',
      size = 'md',
      enterKeyHint = 'done',
      onKeyDown,
      value,
      disabled,
      ...props
    },
    ref
  ) => {
    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      onKeyDown?.(e);
      if (e.defaultPrevented) return;
      if (e.nativeEvent.isComposing || e.key === 'Process' || e.keyCode === 229) return;
      if (e.key === 'Enter') {
        e.currentTarget.blur();
      }
    };
    const variantStyles = {
      sunken: 'bg-(--paper-sunken) border-(--rule-hairline) focus-within:border-(--ink-primary)',
      surface: 'bg-(--paper-sheet) border-(--rule-hairline) focus-within:border-(--ink-primary) shadow-(--shadow-xs)',
      ghost: 'bg-transparent border-transparent focus-within:border-(--ink-primary) focus-within:bg-(--paper-sheet)',
    };

    const sizeStyles = {
      sm: 'h-8 px-2.5 text-xs',
      md: 'h-10 px-3 text-sm',
    };

    const hasValue = value !== undefined && value !== null && value !== '';
    const isSearchField = enterKeyHint === 'search';

    return (
      <div
        data-search={isSearchField ? 'true' : undefined}
        data-has-value={hasValue ? 'true' : undefined}
        className={cn(
          'relative flex items-center rounded-(--input-radius) border transition-colors duration-200',
          isSearchField && 'liquid-search-field',
          variantStyles[variant],
          sizeStyles[size],
          disabled && 'cursor-not-allowed opacity-50',
          className
        )}
      >
        {leftIcon && (
          <span
            className={cn(
              'mr-2 flex shrink-0 items-center text-(--ink-tertiary) transition-colors duration-200',
              isSearchField && 'liquid-search-icon'
            )}
          >
            {leftIcon}
          </span>
        )}

        <input
          ref={ref}
          value={value}
          disabled={disabled}
          enterKeyHint={enterKeyHint}
          onKeyDown={handleKeyDown}
          className={cn(
            'w-full min-w-0 flex-1 border-none bg-transparent text-(--ink-primary) outline-none select-text placeholder:text-(--ink-faint)',
            size === 'sm' ? 'text-xs' : 'text-sm',
            inputClassName
          )}
          {...props}
        />

        {clearable && hasValue && onClear && !disabled && (
          <button
            type="button"
            aria-label={isSearchField ? '清除搜索' : '清除输入'}
            onClick={onClear}
            className="liquid-search-clear relative ml-1 shrink-0 cursor-pointer rounded-full p-0.5 text-(--ink-tertiary) transition-[transform,color,background-color] duration-150 after:absolute after:-inset-1.5 after:content-[''] hover:bg-(--paper-sunken) hover:text-(--ink-primary) active:scale-90"
          >
            <X className="size-3.5 stroke-2" />
          </button>
        )}

        {rightIcon && (
          <span className="ml-2 flex shrink-0 items-center text-(--ink-tertiary)">
            {rightIcon}
          </span>
        )}
      </div>
    );
  }
);

PaperInput.displayName = 'PaperInput';

export default PaperInput;
