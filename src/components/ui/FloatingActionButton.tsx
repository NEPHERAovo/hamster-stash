import React from 'react';
import { PlusIcon as Plus, type Icon } from '@phosphor-icons/react';
import { cn } from '../../utils/cn';
import { triggerHaptic } from '../../utils/haptics';
import { IosHapticSwitchOverlay } from './IosHapticSwitchOverlay';

export interface FloatingActionButtonProps {
  icon?: Icon;
  onClick: () => void;
  title: string;
  rotated?: boolean;
  placement?: 'dock' | 'corner';
  className?: string;
}

export const FloatingActionButton: React.FC<FloatingActionButtonProps> = ({
  icon: IconComp = Plus,
  onClick,
  title,
  rotated = false,
  placement = 'dock',
  className,
}) => {
  const handleClick = () => {
    triggerHaptic('tap');
    onClick();
  };

  return (
    <div
      className={cn(
        'pointer-events-none fixed left-1/2 w-full max-w-[430px] -translate-x-1/2',
        placement === 'dock' ? 'floating-action-dock' : 'bottom-6 z-40'
      )}
    >
      <button
        type="button"
        onClick={handleClick}
        title={title}
        aria-label={title}
        className={cn(
          'floating-action-btn pointer-events-auto absolute bottom-0 flex cursor-pointer items-center justify-center transition-all',
          className
        )}
      >
        <IconComp
          className={cn(
            'floating-action-icon transition-transform duration-200',
            rotated && 'rotate-45'
          )}
        />
      </button>
      <IosHapticSwitchOverlay
        onTrigger={handleClick}
        className="pointer-events-auto top-auto bottom-0 left-auto"
        style={{
          right: 'var(--fab-right)',
          width: 'var(--fab-size)',
          height: 'var(--fab-size)',
          borderRadius: 'var(--fab-radius)',
        }}
      />
    </div>
  );
};

export default FloatingActionButton;
