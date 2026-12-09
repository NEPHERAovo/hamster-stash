import React, { useEffect, useRef } from 'react';
import { BackspaceIcon as Delete } from '@phosphor-icons/react';
import { cn } from '../../utils/cn';
import { flushDeferredIosHaptic, runWithDeferredIosHaptic } from '../../utils/haptics';

const LONG_PRESS_CLEAR_MS = 450;
const CLICK_DEDUP_WINDOW_MS = 500;
const DELETE_DRAG_CANCEL_PX = 36;

export interface TransactionKeypadProps {
  onDigit: (digit: string) => void;
  onOperator: (op: '+' | '-' | '×' | '÷' | 'add-mul' | 'sub-div') => void;
  onBackspace: () => void;
  onClear: () => void;
  onEqual?: () => void;
  onSubmit: (continueAdding: boolean) => void;
  hasOperator?: boolean;
  isEditing?: boolean;
  isSubmitting?: boolean;
  confirmLabel?: string;
  showContinueButton?: boolean;
  includeSafeBottom?: boolean;
  className?: string;
}

const DIGIT_BTN_CLASS =
  'flex h-13 cursor-pointer touch-none items-center justify-center bg-(--paper-sheet) font-mono text-lg font-semibold text-(--ink-primary) transition-colors hover:bg-(--paper-hover) active:bg-(--paper-sunken) data-[pressed=true]:bg-(--paper-sunken)';

const OP_BTN_CLASS =
  'keypad-op-btn flex h-13 cursor-pointer touch-none items-center justify-center bg-(--paper-sunken) text-(--ink-secondary) transition-colors hover:bg-(--paper-hover) active:bg-(--paper-sunken) data-[pressed=true]:brightness-95';

export const TransactionKeypad: React.FC<TransactionKeypadProps> = ({
  onDigit,
  onOperator,
  onBackspace,
  onClear,
  onSubmit,
  isEditing = false,
  isSubmitting = false,
  confirmLabel,
  showContinueButton,
  includeSafeBottom = true,
  className,
}) => {
  const resolvedShowContinue = showContinueButton ?? !isEditing;
  const resolvedConfirmLabel = confirmLabel ?? (isEditing ? '保存' : '完成');

  const longPressTimerRef = useRef<number | null>(null);
  const didLongPressRef = useRef(false);
  const deletePointerRef = useRef<{ id: number; startX: number; startY: number } | null>(null);
  const skipNextClickRef = useRef<Map<string, number>>(new Map());

  const cancelLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => cancelLongPress, []);

  const setPressedAttr = (el: EventTarget & HTMLButtonElement, pressed: boolean) => {
    if (pressed) {
      el.setAttribute('data-pressed', 'true');
    } else {
      el.removeAttribute('data-pressed');
    }
  };

  const shouldSkipSyntheticClick = (keyId: string): boolean => {
    const ts = skipNextClickRef.current.get(keyId);
    if (ts === undefined) return false;
    skipNextClickRef.current.delete(keyId);
    return performance.now() - ts < CLICK_DEDUP_WINDOW_MS;
  };

  const bindInstantKey = (keyId: string, action: () => void) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      setPressedAttr(e.currentTarget, true);
      skipNextClickRef.current.set(keyId, performance.now());
      runWithDeferredIosHaptic(action);
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      setPressedAttr(e.currentTarget, false);
      flushDeferredIosHaptic();
    },
    onTouchEnd: () => {
      flushDeferredIosHaptic();
    },
    onPointerLeave: (e: React.PointerEvent<HTMLButtonElement>) => {
      setPressedAttr(e.currentTarget, false);
    },
    onPointerCancel: (e: React.PointerEvent<HTMLButtonElement>) => {
      setPressedAttr(e.currentTarget, false);
    },
    onClick: () => {
      flushDeferredIosHaptic();
      if (shouldSkipSyntheticClick(keyId)) return;
      action();
    },
  });

  const handleDeletePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    cancelLongPress();
    setPressedAttr(e.currentTarget, true);
    didLongPressRef.current = false;
    const pointerId = e.pointerId ?? 0;
    deletePointerRef.current = {
      id: pointerId,
      startX: e.clientX,
      startY: e.clientY,
    };
    if (typeof e.currentTarget.setPointerCapture === 'function') {
      try {
        e.currentTarget.setPointerCapture(pointerId);
      } catch {
        void 0;
      }
    }
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      didLongPressRef.current = true;
      deletePointerRef.current = null;
      onClear();
    }, LONG_PRESS_CLEAR_MS);
  };

  const handleDeletePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const active = deletePointerRef.current;
    if (!active || active.id !== (e.pointerId ?? 0)) return;
    if (Math.hypot(e.clientX - active.startX, e.clientY - active.startY) > DELETE_DRAG_CANCEL_PX) {
      cancelLongPress();
      deletePointerRef.current = null;
      setPressedAttr(e.currentTarget, false);
    }
  };

  const handleDeletePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    setPressedAttr(e.currentTarget, false);
    cancelLongPress();
    const active = deletePointerRef.current;
    const pointerId = e.pointerId ?? 0;
    if (!active || active.id !== pointerId) return;

    deletePointerRef.current = null;
    skipNextClickRef.current.set('backspace', performance.now());
    if (!didLongPressRef.current) {
      onBackspace();
    } else {
      didLongPressRef.current = false;
    }
  };

  const handleDeletePointerCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    setPressedAttr(e.currentTarget, false);
    cancelLongPress();
    deletePointerRef.current = null;
  };

  const handleDeleteClick = () => {
    if (shouldSkipSyntheticClick('backspace')) return;
    if (didLongPressRef.current) {
      didLongPressRef.current = false;
      return;
    }
    onBackspace();
  };

  return (
    <div
      data-sheet-no-drag="true"
      className={cn('keypad-container w-full bg-(--paper-sheet) select-none', className)}
    >
      <div className="keypad-tray grid touch-none grid-cols-4 gap-[0.5px] bg-(--rule-hairline) pt-[0.5px]">
        <button
          type="button"
          {...bindInstantKey('digit-1', () => onDigit('1'))}
          className={DIGIT_BTN_CLASS}
        >
          1
        </button>
        <button
          type="button"
          {...bindInstantKey('digit-2', () => onDigit('2'))}
          className={DIGIT_BTN_CLASS}
        >
          2
        </button>
        <button
          type="button"
          {...bindInstantKey('digit-3', () => onDigit('3'))}
          className={DIGIT_BTN_CLASS}
        >
          3
        </button>
        <button
          type="button"
          {...bindInstantKey('op-add-mul', () => onOperator('add-mul'))}
          className={cn(OP_BTN_CLASS, 'font-mono text-sm font-bold')}
          title="加法与乘法运算"
          aria-label="加或乘"
        >
          + / ×
        </button>

        <button
          type="button"
          {...bindInstantKey('digit-4', () => onDigit('4'))}
          className={DIGIT_BTN_CLASS}
        >
          4
        </button>
        <button
          type="button"
          {...bindInstantKey('digit-5', () => onDigit('5'))}
          className={DIGIT_BTN_CLASS}
        >
          5
        </button>
        <button
          type="button"
          {...bindInstantKey('digit-6', () => onDigit('6'))}
          className={DIGIT_BTN_CLASS}
        >
          6
        </button>
        <button
          type="button"
          {...bindInstantKey('op-sub-div', () => onOperator('sub-div'))}
          className={cn(OP_BTN_CLASS, 'font-mono text-sm font-bold')}
          title="减法与除法运算"
          aria-label="减或除"
        >
          − / ÷
        </button>

        <button
          type="button"
          {...bindInstantKey('digit-7', () => onDigit('7'))}
          className={DIGIT_BTN_CLASS}
        >
          7
        </button>
        <button
          type="button"
          {...bindInstantKey('digit-8', () => onDigit('8'))}
          className={DIGIT_BTN_CLASS}
        >
          8
        </button>
        <button
          type="button"
          {...bindInstantKey('digit-9', () => onDigit('9'))}
          className={DIGIT_BTN_CLASS}
        >
          9
        </button>
        {resolvedShowContinue ? (
          <button
            type="button"
            onClick={() => onSubmit(true)}
            disabled={isSubmitting}
            className={cn(OP_BTN_CLASS, 'text-xs font-semibold')}
            title="保存并继续记录下一笔"
          >
            再记一笔
          </button>
        ) : (
          <button
            type="button"
            {...bindInstantKey('clear', onClear)}
            className={cn(OP_BTN_CLASS, 'font-mono text-xs font-semibold text-(--ink-tertiary)')}
            title="清空重置"
          >
            C
          </button>
        )}

        <button
          type="button"
          {...bindInstantKey('digit-dot', () => onDigit('.'))}
          className={cn(DIGIT_BTN_CLASS, 'text-xl font-bold')}
        >
          .
        </button>
        <button
          type="button"
          {...bindInstantKey('digit-0', () => onDigit('0'))}
          className={DIGIT_BTN_CLASS}
        >
          0
        </button>
        <button
          type="button"
          onClick={handleDeleteClick}
          onPointerDown={handleDeletePointerDown}
          onPointerMove={handleDeletePointerMove}
          onPointerUp={handleDeletePointerUp}
          onPointerCancel={handleDeletePointerCancel}
          onContextMenu={(e) => e.preventDefault()}
          className={OP_BTN_CLASS}
          title="退格"
          aria-label="退格"
        >
          <Delete className="stroke-1.8 size-4.5" />
        </button>

        <button
          type="button"
          onClick={() => onSubmit(false)}
          disabled={isSubmitting}
          className="active:scale-0.98 flex h-13 cursor-pointer touch-none items-center justify-center bg-(--btn-primary-bg) font-mono text-xs font-bold tracking-wider text-(--btn-primary-fg) uppercase shadow-xs transition-all hover:opacity-95"
        >
          {resolvedConfirmLabel}
        </button>
      </div>
      {includeSafeBottom && (
        <div className="keypad-safe-bottom h-(--safe-bottom) w-full bg-(--paper-sheet)" />
      )}
    </div>
  );
};

export default TransactionKeypad;
