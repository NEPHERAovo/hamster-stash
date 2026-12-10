import React from 'react';
import { cn } from '../../utils/cn';
import { shouldUseIosSwitchOverlay } from '../../utils/haptics';

function attachIosSwitchAttribute(el: HTMLInputElement | null): void {
  if (el) {
    el.setAttribute('switch', '');
  }
}

export interface IosHapticSwitchOverlayProps {
  onTrigger?: (e: React.MouseEvent<HTMLInputElement>) => void;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

export const IosHapticSwitchOverlay: React.FC<IosHapticSwitchOverlayProps> = ({
  onTrigger,
  disabled = false,
  className,
  style,
}) => {
  if (disabled || !shouldUseIosSwitchOverlay()) return null;

  return (
    <label
      aria-hidden="true"
      className={cn(
        'absolute inset-0 z-10 m-0 flex cursor-pointer items-center justify-center opacity-0',
        className
      )}
      style={style}
    >
      <input
        ref={attachIosSwitchAttribute}
        type="checkbox"
        tabIndex={-1}
        aria-hidden="true"
        onClick={(e) => {
          if (!onTrigger) return;
          e.stopPropagation();
          onTrigger(e);
        }}
        className="m-0 size-full cursor-pointer"
      />
    </label>
  );
};
