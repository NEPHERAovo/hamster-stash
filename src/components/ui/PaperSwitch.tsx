import React from 'react';
import { useThemeStore } from '../../stores/useThemeStore';
import { cn } from '../../utils/cn';
import { shouldUseIosSwitchOverlay, triggerHaptic } from '../../utils/haptics';
import { IosHapticSwitchOverlay } from './IosHapticSwitchOverlay';
import { LiquidGlassSwitch } from './liquid-glass/LiquidGlassSwitch';

export interface PaperSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  animate?: boolean;
  title?: string;
  id?: string;
  className?: string;
  'aria-label'?: string;
  'aria-checked'?: boolean;
}

export const PaperSwitch: React.FC<PaperSwitchProps> = (props) => {
  const uiStyle = useThemeStore((s) => s.uiStyle);

  if (uiStyle === 'modern') {
    return <LiquidGlassSwitch {...props} />;
  }

  const {
    checked,
    onChange,
    disabled = false,
    animate = true,
    title,
    id,
    className,
    'aria-label': ariaLabel,
  } = props;

  const useIosOverlay = shouldUseIosSwitchOverlay();
  const handleToggle = () => {
    if (!disabled) {
      triggerHaptic('tap');
      onChange(!checked);
    }
  };

  const buttonEl = (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      title={title || ariaLabel}
      disabled={disabled}
      onClick={handleToggle}
      className={cn(
        'relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border select-none',
        animate && 'transition-colors',
        checked
          ? 'border-(--color-income) bg-(--color-income)'
          : 'border-(--rule-hairline) bg-(--paper-sunken)',
        disabled && 'cursor-not-allowed opacity-40',
        className
      )}
    >
      <span
        className={cn(
          'pointer-events-none absolute top-1/2 block size-3.5 -translate-y-1/2 rounded-full bg-(--paper-sheet) shadow-2xs',
          animate && 'transition-all duration-200',
          checked ? 'left-[18px]' : 'left-0.5'
        )}
      />
    </button>
  );

  if (!useIosOverlay) {
    return buttonEl;
  }

  return (
    <span className="relative inline-flex shrink-0">
      {buttonEl}
      <IosHapticSwitchOverlay disabled={disabled} onTrigger={handleToggle} />
    </span>
  );
};

export default PaperSwitch;
