import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useConfirmStore } from '../../stores/useConfirmStore';
import { useOverlayStore } from '../../stores/useOverlayStore';
import { PaperButton } from './PaperButton';
import { IosHapticSwitchOverlay } from './IosHapticSwitchOverlay';
import { cn } from '../../utils/cn';
import { useCloseWatcher } from '../../hooks/useCloseWatcher';

export const ConfirmDialog: React.FC = () => {
  const [mounted, setMounted] = useState(false);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);
  const confirmBtnRef = useRef<HTMLButtonElement>(null);
  const isOpen = useConfirmStore((s) => s.isOpen);
  const options = useConfirmStore((s) => s.options);
  const handleResolve = useConfirmStore((s) => s.handleResolve);

  useEffect(() => {
    setMounted(true);
  }, []);

  useCloseWatcher({
    isOpen: mounted && isOpen,
    onClose: () => handleResolve(false),
  });

  useEffect(() => {
    if (!mounted || !isOpen) return;
    useOverlayStore.getState().incrementModal();
    return () => {
      useOverlayStore.getState().decrementModal();
    };
  }, [mounted, isOpen]);

  useEffect(() => {
    if (!mounted || !isOpen || !options) return;
    const target = options.isDestructive ? cancelBtnRef.current : confirmBtnRef.current;
    target?.focus();
  }, [mounted, isOpen, options]);

  if (!mounted || !isOpen || !options) {
    return null;
  }

  return createPortal(
    <div
      className="fixed inset-0 z-100 flex items-center justify-center p-4 select-none"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-message"
    >
      <div
        className="fixed inset-0 bg-black/45 transition-opacity duration-200"
        onClick={() => handleResolve(false)}
        aria-hidden="true"
      />

      <div
        className={cn(
          'liquid-alert-card relative z-10 w-full max-w-85 scale-100 p-5 shadow-2xl transition-[transform,opacity] duration-200',
          'paper-card rounded-(--radius-lg) border border-(--rule-hairline) bg-(--paper-sheet)'
        )}
      >
        <div
          className="washi-tape pointer-events-none absolute -top-3 left-1/2 h-4.5 w-20 -translate-x-1/2"
          aria-hidden="true"
        />

        <div className="space-y-2 pt-1">
          <h3
            id="confirm-dialog-title"
            className="text-base font-bold tracking-tight text-(--ink-solid)"
          >
            {options.title || '操作确认'}
          </h3>
          <p
            id="confirm-dialog-message"
            className="text-[13px] leading-relaxed text-(--ink-secondary)"
          >
            {options.message}
          </p>
        </div>

        <div className="mt-1 flex items-center gap-2.5 border-t border-dashed border-(--rule-hairline)/60 pt-4">
          <PaperButton
            ref={cancelBtnRef}
            type="button"
            variant="sunken"
            size="sm"
            className="flex-1"
            onClick={() => handleResolve(false)}
          >
            {options.cancelText || '取消'}
          </PaperButton>
          <div className="relative flex-1">
            <PaperButton
              ref={confirmBtnRef}
              type="button"
              variant={options.isDestructive ? 'danger' : 'primary'}
              size="sm"
              fullWidth
              haptic={options.isDestructive ? 'warning' : 'confirm'}
              onClick={() => handleResolve(true)}
            >
              {options.confirmText || '确定'}
            </PaperButton>
            <IosHapticSwitchOverlay onTrigger={() => handleResolve(true)} />
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default ConfirmDialog;
