import React from 'react';
import { useThemeStore } from '../../stores/useThemeStore';
import { cn } from '../../utils/cn';
import { shouldUseIosSwitchOverlay, triggerHaptic } from '../../utils/haptics';
import { IosHapticSwitchOverlay } from './IosHapticSwitchOverlay';
import { LiquidGlassSegToggle } from './liquid-glass/LiquidGlassSegToggle';

export interface SegToggleOption<T extends string | number> {
  value: T;
  label: string;
  count?: number;
  icon?: React.ReactNode;
}

export interface SegToggleProps<T extends string | number> {
  options: SegToggleOption<T>[];
  value: T;
  onChange: (value: T) => void;
  size?: 'xs' | 'sm' | 'md';
  fullWidth?: boolean;
  className?: string;
}

export function SegToggle<T extends string | number>(props: SegToggleProps<T>) {
  const uiStyle = useThemeStore((s) => s.uiStyle);

  if (uiStyle === 'modern') {
    return <LiquidGlassSegToggle {...props} />;
  }

  const { options, value, onChange, size = 'md', fullWidth = true, className } = props;
  const useIosOverlay = shouldUseIosSwitchOverlay();
  const sizeStyles = {
    xs: 'text-xs py-1 px-1.5',
    sm: 'text-xs py-1 px-2.5',
    md: 'text-sm py-1.5 px-3.5',
  };

  return (
    <div
      className={cn(
        'inline-flex items-center rounded-(--toggle-radius) border border-(--rule-hairline) bg-(--toggle-bg) transition-colors duration-200 select-none',
        size === 'xs' ? 'p-0.5' : 'p-1',
        fullWidth && 'w-full',
        className
      )}
    >
      {options.map((option) => {
        const isSelected = option.value === value;
        const handleSelect = () => {
          if (!isSelected) {
            triggerHaptic('tap');
          }
          onChange(option.value);
        };
        const btn = (
          <button
            key={useIosOverlay ? undefined : String(option.value)}
            type="button"
            aria-pressed={isSelected}
            data-seg-btn="true"
            onClick={handleSelect}
            className={cn(
              'inline-flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-(--toggle-item-radius) font-medium whitespace-nowrap tabular-nums transition-[color,background-color,box-shadow] duration-150',
              sizeStyles[size],
              isSelected
                ? 'bg-(--toggle-active-bg) text-(--toggle-active-fg) shadow-xs'
                : 'text-(--ink-tertiary) hover:text-(--ink-primary)'
            )}
          >
            {option.icon && <span className="flex shrink-0 items-center">{option.icon}</span>}
            <span className="inline-flex items-baseline gap-0.5">
              <span>{option.label}</span>
              {option.count !== undefined && (
                <span
                  className={cn(
                    'font-mono text-[10px] leading-none font-normal tabular-nums',
                    isSelected ? 'text-(--toggle-active-fg) opacity-65' : 'opacity-70'
                  )}
                >
                  {option.count}
                </span>
              )}
            </span>
          </button>
        );
        if (!useIosOverlay) {
          return btn;
        }
        return (
          <div key={String(option.value)} className="relative flex flex-1">
            {btn}
            <IosHapticSwitchOverlay disabled={isSelected} onTrigger={handleSelect} />
          </div>
        );
      })}
    </div>
  );
}

export default SegToggle;
