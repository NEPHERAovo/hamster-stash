import React from 'react';
import { CheckCircleIcon as CheckCircle2, WarningCircleIcon as AlertCircle, InfoIcon as Info, WarningIcon as AlertTriangle } from '@phosphor-icons/react';
import { useToastStore } from '../../stores/useToastStore';
import { cn } from '../../utils/cn';

export const Toast: React.FC = () => {
  const currentToast = useToastStore((state) => state.currentToast);

  if (!currentToast) return null;

  const { Icon, iconClass } = (() => {
    switch (currentToast.type) {
      case 'error':
        return { Icon: AlertCircle, iconClass: 'text-(--color-expense)' };
      case 'warning':
        return { Icon: AlertTriangle, iconClass: 'text-(--cat-food)' };
      case 'info':
        return { Icon: Info, iconClass: 'text-(--color-accent)' };
      case 'success':
      default:
        return { Icon: CheckCircle2, iconClass: 'text-(--color-income)' };
    }
  })();

  const isError = currentToast.type === 'error';

  return (
    <div
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      aria-atomic="true"
      className="pointer-events-none fixed inset-x-0 top-0 z-350 flex justify-center px-4 pt-[calc(env(safe-area-inset-top,0px)+12px)]"
    >
      <div
        className={cn(
          'liquid-toast-pill flex max-w-[88vw] items-center gap-2 rounded-2xl px-3.5 py-2 text-xs font-medium shadow-[0_4px_16px_rgba(0,0,0,0.14)] backdrop-blur-md select-none sm:max-w-90',
          'bg-(--ink-solid)/90 text-(--paper-sheet)',
          'animate-[toastSlideDown_0.22s_cubic-bezier(0.16,1,0.3,1)_forwards]'
        )}
      >
        <Icon className={cn('size-3.5 shrink-0 stroke-2', iconClass)} aria-hidden="true" />
        <span className="line-clamp-2 leading-snug break-words whitespace-pre-line">
          {currentToast.text}
        </span>
      </div>
    </div>
  );
};

export default Toast;
