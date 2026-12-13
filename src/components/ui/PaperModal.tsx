import React, { useEffect, useId } from 'react';
import { createPortal } from 'react-dom';
import { XIcon as X } from '@phosphor-icons/react';
import { cn } from '../../utils/cn';
import { useSheetDismissGesture } from '../../hooks/useSheetDismissGesture';
import { useOverlayStore } from '../../stores/useOverlayStore';

export interface PaperModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  headerExtra?: React.ReactNode;
  showHandle?: boolean;
  children: React.ReactNode;
  className?: string;
}

export const PaperModal: React.FC<PaperModalProps> = ({
  isOpen,
  onClose,
  title,
  headerExtra,
  showHandle = true,
  children,
  className,
}) => {
  const titleId = useId();
  const { shouldRender, backdropRef, sheetRef, closeWithAnimation } = useSheetDismissGesture({
    isOpen,
    onClose,
    maxThreshold: 100,
    lockBodyScroll: true,
  });

  useEffect(() => {
    if (!isOpen) return;
    useOverlayStore.getState().incrementModal();
    return () => {
      useOverlayStore.getState().decrementModal();
    };
  }, [isOpen]);

  if (typeof document === 'undefined' || !shouldRender) return null;

  return createPortal(
    <div
      className={cn(
        'fixed inset-0 z-50 flex items-end justify-center select-none',
        isOpen ? 'pointer-events-auto' : 'pointer-events-none'
      )}
      role="dialog"
      aria-modal="true"
      aria-labelledby={title ? titleId : undefined}
    >
      <div
        ref={backdropRef}
        className="fixed inset-0 bg-black/40 opacity-0 backdrop-blur-[2px] will-change-[opacity]"
        onClick={() => closeWithAnimation(240)}
        aria-hidden="true"
      />

      <div
        ref={sheetRef}
        className={cn(
          'paper-modal-sheet relative flex max-h-[92dvh] w-full max-w-full flex-col overflow-hidden will-change-transform sm:max-w-lg md:max-w-xl',
          'rounded-t-(--radius-lg) rounded-b-none border-t border-(--rule-hairline) bg-(--paper-sheet) pb-(--safe-bottom) shadow-2xl sm:rounded-b-(--radius-lg) sm:border sm:pb-0',
          className
        )}
      >
        {showHandle && (
          <div
            className="flex items-center justify-center py-2.5 select-none"
            aria-hidden="true"
          >
            <div className="h-1 w-9 rounded-full bg-(--ink-tertiary)/30" />
          </div>
        )}

        {(title || headerExtra) && (
          <div className="flex shrink-0 items-center justify-between border-b border-(--rule-hairline)/60 px-4 pt-3.5 pb-2.5">
            <div>
              {title && (
                <h3 id={titleId} className="text-base font-semibold text-(--ink-primary)">
                  {title}
                </h3>
              )}
            </div>

            <div className="flex items-center gap-2">
              {headerExtra}
              <button
                type="button"
                onClick={() => closeWithAnimation(240)}
                className="paper-icon-btn relative cursor-pointer rounded-full p-1 text-(--ink-tertiary) transition-colors hover:bg-(--paper-sunken) hover:text-(--ink-primary)"
                title="关闭"
                aria-label="关闭"
              >
                <X className="size-4" />
              </button>
            </div>
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto">
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
};

export default PaperModal;
