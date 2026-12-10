import React, { useEffect, useRef } from 'react';
import { BackspaceIcon as Delete } from '@phosphor-icons/react';
import { cn } from '../../utils/cn';
import { shouldUseIosSwitchOverlay } from '../../utils/haptics';
import { IosHapticSwitchOverlay } from '../ui/IosHapticSwitchOverlay';

const LONG_PRESS_CLEAR_MS = 450;
const CLICK_DEDUP_WINDOW_MS = 500;
const DELETE_DRAG_CANCEL_PX = 36;
const SUBMIT_RELEASE_SLOP_PX = 8;

export interface TransactionKeypadProps {
  onDigit: (digit: string) => void;
  onOperator: (op: '+' | '-' | '×' | '÷' | 'add-mul' | 'sub-div') => void;
  onBackspace: () => void;
  onClear: () => void;
  onEqual?: () => void;
  onSubmit: (continueAdding: boolean) => void;
  hasOperator?: boolean;
  trailingOperator?: '+' | '-' | '×' | '÷' | null;
  isEditing?: boolean;
  isSubmitting?: boolean;
  confirmLabel?: string;
  showContinueButton?: boolean;
  includeSafeBottom?: boolean;
  className?: string;
}

const DIGIT_BTN_CLASS =
  'flex h-13 w-full cursor-pointer touch-none items-center justify-center bg-(--paper-sheet) font-mono text-lg font-semibold text-(--ink-primary) transition-colors hover:bg-(--paper-hover) active:bg-(--paper-sunken) data-[pressed=true]:bg-(--paper-sunken)';

const OP_BTN_CLASS =
  'keypad-op-btn flex h-13 w-full cursor-pointer touch-none items-center justify-center bg-(--paper-sunken) text-(--ink-secondary) transition-colors hover:bg-(--paper-hover) active:bg-(--paper-sunken) data-[pressed=true]:brightness-95';

const SUBMIT_BTN_CLASS =
  'active:scale-[0.98] data-[pressed=true]:scale-[0.98] flex h-13 w-full cursor-pointer touch-none items-center justify-center bg-(--btn-primary-bg) font-mono text-xs font-bold tracking-wider text-(--btn-primary-fg) uppercase shadow-xs transition-all hover:opacity-95';

function isPointInsideElement(el: HTMLElement, clientX: number, clientY: number): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return true;
  return (
    clientX >= rect.left - SUBMIT_RELEASE_SLOP_PX &&
    clientX <= rect.right + SUBMIT_RELEASE_SLOP_PX &&
    clientY >= rect.top - SUBMIT_RELEASE_SLOP_PX &&
    clientY <= rect.bottom + SUBMIT_RELEASE_SLOP_PX
  );
}

export const TransactionKeypad: React.FC<TransactionKeypadProps> = ({
  onDigit,
  onOperator,
  onBackspace,
  onClear,
  onSubmit,
  trailingOperator = null,
  isEditing = false,
  isSubmitting = false,
  confirmLabel,
  showContinueButton,
  includeSafeBottom = true,
  className,
}) => {
  const resolvedShowContinue = showContinueButton ?? !isEditing;
  const resolvedConfirmLabel = confirmLabel ?? (isEditing ? '保存' : '完成');
  const useIosOverlay = shouldUseIosSwitchOverlay();
  let plusSymbolClass = 'text-(--ink-primary)';
  let mulSymbolClass = 'text-(--ink-tertiary)';
  if (trailingOperator === '+') {
    plusSymbolClass = 'text-(--ink-faint)';
    mulSymbolClass = 'text-(--ink-solid)';
  } else if (trailingOperator === '×') {
    plusSymbolClass = 'text-(--ink-solid)';
    mulSymbolClass = 'text-(--ink-faint)';
  }

  let minusSymbolClass = 'text-(--ink-primary)';
  let divSymbolClass = 'text-(--ink-tertiary)';
  if (trailingOperator === '-') {
    minusSymbolClass = 'text-(--ink-faint)';
    divSymbolClass = 'text-(--ink-solid)';
  } else if (trailingOperator === '÷') {
    minusSymbolClass = 'text-(--ink-solid)';
    divSymbolClass = 'text-(--ink-faint)';
  }

  const containerRef = useRef<HTMLDivElement>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const didLongPressRef = useRef(false);
  const deletePointerRef = useRef<{ id: number; startX: number; startY: number } | null>(null);
  const submitPointerRef = useRef<{ id: number; keyId: string } | null>(null);
  const skipNextClickRef = useRef<Map<string, number>>(new Map());

  const cancelLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => cancelLongPress, []);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || useIosOverlay) return;

    // On Android browsers, touch-action: none does not cancel the OS LONG_PRESS haptic timer;
    // preventing touchstart default suppresses duplicate system long-press vibrations on all keys.
    const handleTouchStart = (e: TouchEvent) => {
      if (e.cancelable) {
        e.preventDefault();
      }
    };

    el.addEventListener('touchstart', handleTouchStart, { passive: false });
    return () => {
      el.removeEventListener('touchstart', handleTouchStart);
    };
  }, [useIosOverlay]);

  const setPressedState = (target: HTMLElement, pressed: boolean) => {
    const btn = target.tagName === 'BUTTON' ? target : target.querySelector('button');
    if (!btn) return;
    if (pressed) {
      btn.setAttribute('data-pressed', 'true');
    } else {
      btn.removeAttribute('data-pressed');
    }
  };

  const shouldSkipSyntheticClick = (keyId: string): boolean => {
    const ts = skipNextClickRef.current.get(keyId);
    if (ts === undefined) return false;
    skipNextClickRef.current.delete(keyId);
    return performance.now() - ts < CLICK_DEDUP_WINDOW_MS;
  };

  const createInstantHandlers = (keyId: string, action: () => void) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      setPressedState(e.currentTarget, true);
      skipNextClickRef.current.set(keyId, performance.now());
      action();
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      setPressedState(e.currentTarget, false);
    },
    onPointerLeave: (e: React.PointerEvent<HTMLElement>) => {
      setPressedState(e.currentTarget, false);
    },
    onPointerCancel: (e: React.PointerEvent<HTMLElement>) => {
      setPressedState(e.currentTarget, false);
    },
  });

  const createInstantClick = (keyId: string, action: () => void) => () => {
    if (shouldSkipSyntheticClick(keyId)) return;
    action();
  };

  const createSubmitHandlers = (keyId: string, continueAdding: boolean) => ({
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (isSubmitting || (e.pointerType === 'mouse' && e.button !== 0)) return;
      setPressedState(e.currentTarget, true);
      submitPointerRef.current = { id: e.pointerId ?? 0, keyId };
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      setPressedState(e.currentTarget, false);
      const active = submitPointerRef.current;
      const pointerId = e.pointerId ?? 0;
      if (!active || active.id !== pointerId || active.keyId !== keyId) return;
      submitPointerRef.current = null;
      if (isSubmitting || useIosOverlay) return;
      if (isPointInsideElement(e.currentTarget, e.clientX, e.clientY)) {
        skipNextClickRef.current.set(keyId, performance.now());
        onSubmit(continueAdding);
      }
    },
    ...(useIosOverlay
      ? {
          onClick: (e: React.MouseEvent<HTMLElement>) => {
            if (isSubmitting) return;
            if ((e.target as HTMLElement).tagName !== 'INPUT') return;
            onSubmit(continueAdding);
          },
        }
      : {}),
    onPointerLeave: (e: React.PointerEvent<HTMLElement>) => {
      setPressedState(e.currentTarget, false);
    },
    onPointerCancel: (e: React.PointerEvent<HTMLElement>) => {
      setPressedState(e.currentTarget, false);
      if (submitPointerRef.current?.keyId === keyId) {
        submitPointerRef.current = null;
      }
    },
  });

  const createSubmitClick = (keyId: string, continueAdding: boolean) => () => {
    if (isSubmitting || shouldSkipSyntheticClick(keyId)) return;
    onSubmit(continueAdding);
  };

  const deletePointerHandlers = {
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      cancelLongPress();
      setPressedState(e.currentTarget, true);
      didLongPressRef.current = false;
      const pointerId = e.pointerId ?? 0;
      deletePointerRef.current = {
        id: pointerId,
        startX: e.clientX,
        startY: e.clientY,
      };
      if (!useIosOverlay && typeof e.currentTarget.setPointerCapture === 'function') {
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
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const active = deletePointerRef.current;
      if (!active || active.id !== (e.pointerId ?? 0)) return;
      if (Math.hypot(e.clientX - active.startX, e.clientY - active.startY) > DELETE_DRAG_CANCEL_PX) {
        cancelLongPress();
        deletePointerRef.current = null;
        setPressedState(e.currentTarget, false);
      }
    },
    onPointerUp: (e: React.PointerEvent<HTMLElement>) => {
      setPressedState(e.currentTarget, false);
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
    },
    onPointerCancel: (e: React.PointerEvent<HTMLElement>) => {
      setPressedState(e.currentTarget, false);
      cancelLongPress();
      deletePointerRef.current = null;
    },
  };

  const handleDeleteClick = () => {
    if (shouldSkipSyntheticClick('backspace')) return;
    if (didLongPressRef.current) {
      didLongPressRef.current = false;
      return;
    }
    onBackspace();
  };

  const renderKeyCell = (
    pointerHandlers: React.DOMAttributes<HTMLElement>,
    button: React.ReactElement<React.ButtonHTMLAttributes<HTMLButtonElement>>,
    allowIosOverlay = true
  ) => {
    if (!useIosOverlay || !allowIosOverlay) {
      return React.cloneElement(button, pointerHandlers);
    }
    return (
      <div className="relative h-13 w-full" {...pointerHandlers}>
        {button}
        <IosHapticSwitchOverlay className="touch-none" />
      </div>
    );
  };

  return (
    <div
      ref={containerRef}
      data-sheet-no-drag="true"
      onContextMenu={(e) => e.preventDefault()}
      className={cn('keypad-container w-full bg-(--paper-sheet) select-none', className)}
    >
      <div className="keypad-tray grid touch-none grid-cols-4 gap-[0.5px] bg-(--rule-hairline) pt-[0.5px]">
        {renderKeyCell(
          createInstantHandlers('digit-1', () => onDigit('1')),
          <button
            type="button"
            onClick={createInstantClick('digit-1', () => onDigit('1'))}
            className={DIGIT_BTN_CLASS}
          >
            1
          </button>
        )}
        {renderKeyCell(
          createInstantHandlers('digit-2', () => onDigit('2')),
          <button
            type="button"
            onClick={createInstantClick('digit-2', () => onDigit('2'))}
            className={DIGIT_BTN_CLASS}
          >
            2
          </button>
        )}
        {renderKeyCell(
          createInstantHandlers('digit-3', () => onDigit('3')),
          <button
            type="button"
            onClick={createInstantClick('digit-3', () => onDigit('3'))}
            className={DIGIT_BTN_CLASS}
          >
            3
          </button>
        )}
        {renderKeyCell(
          createInstantHandlers('op-add-mul', () => onOperator('add-mul')),
          <button
            type="button"
            onClick={createInstantClick('op-add-mul', () => onOperator('add-mul'))}
            className={cn(OP_BTN_CLASS, 'font-mono text-sm font-bold')}
            title="加法与乘法运算"
            aria-label="加或乘"
          >
            <span className={cn('transition-colors', plusSymbolClass)}>+</span>
            <span className="mx-0.5 text-xs font-normal text-(--ink-faint)">/</span>
            <span className={cn('transition-colors', mulSymbolClass)}>×</span>
          </button>
        )}

        {renderKeyCell(
          createInstantHandlers('digit-4', () => onDigit('4')),
          <button
            type="button"
            onClick={createInstantClick('digit-4', () => onDigit('4'))}
            className={DIGIT_BTN_CLASS}
          >
            4
          </button>
        )}
        {renderKeyCell(
          createInstantHandlers('digit-5', () => onDigit('5')),
          <button
            type="button"
            onClick={createInstantClick('digit-5', () => onDigit('5'))}
            className={DIGIT_BTN_CLASS}
          >
            5
          </button>
        )}
        {renderKeyCell(
          createInstantHandlers('digit-6', () => onDigit('6')),
          <button
            type="button"
            onClick={createInstantClick('digit-6', () => onDigit('6'))}
            className={DIGIT_BTN_CLASS}
          >
            6
          </button>
        )}
        {renderKeyCell(
          createInstantHandlers('op-sub-div', () => onOperator('sub-div')),
          <button
            type="button"
            onClick={createInstantClick('op-sub-div', () => onOperator('sub-div'))}
            className={cn(OP_BTN_CLASS, 'font-mono text-sm font-bold')}
            title="减法与除法运算"
            aria-label="减或除"
          >
            <span className={cn('transition-colors', minusSymbolClass)}>−</span>
            <span className="mx-0.5 text-xs font-normal text-(--ink-faint)">/</span>
            <span className={cn('transition-colors', divSymbolClass)}>÷</span>
          </button>
        )}

        {renderKeyCell(
          createInstantHandlers('digit-7', () => onDigit('7')),
          <button
            type="button"
            onClick={createInstantClick('digit-7', () => onDigit('7'))}
            className={DIGIT_BTN_CLASS}
          >
            7
          </button>
        )}
        {renderKeyCell(
          createInstantHandlers('digit-8', () => onDigit('8')),
          <button
            type="button"
            onClick={createInstantClick('digit-8', () => onDigit('8'))}
            className={DIGIT_BTN_CLASS}
          >
            8
          </button>
        )}
        {renderKeyCell(
          createInstantHandlers('digit-9', () => onDigit('9')),
          <button
            type="button"
            onClick={createInstantClick('digit-9', () => onDigit('9'))}
            className={DIGIT_BTN_CLASS}
          >
            9
          </button>
        )}
        {resolvedShowContinue
          ? renderKeyCell(
              createSubmitHandlers('submit-continue', true),
              <button
                type="button"
                onClick={createSubmitClick('submit-continue', true)}
                disabled={isSubmitting}
                className={cn(OP_BTN_CLASS, 'text-xs font-semibold')}
                title="保存并继续记录下一笔"
              >
                再记一笔
              </button>,
              !isSubmitting
            )
          : renderKeyCell(
              createInstantHandlers('clear', onClear),
              <button
                type="button"
                onClick={createInstantClick('clear', onClear)}
                className={cn(OP_BTN_CLASS, 'font-mono text-xs font-semibold text-(--ink-tertiary)')}
                title="清空重置"
              >
                C
              </button>
            )}

        {renderKeyCell(
          createInstantHandlers('digit-dot', () => onDigit('.')),
          <button
            type="button"
            onClick={createInstantClick('digit-dot', () => onDigit('.'))}
            className={cn(DIGIT_BTN_CLASS, 'text-xl font-bold')}
          >
            .
          </button>
        )}
        {renderKeyCell(
          createInstantHandlers('digit-0', () => onDigit('0')),
          <button
            type="button"
            onClick={createInstantClick('digit-0', () => onDigit('0'))}
            className={DIGIT_BTN_CLASS}
          >
            0
          </button>
        )}
        {renderKeyCell(
          deletePointerHandlers,
          <button
            type="button"
            onClick={handleDeleteClick}
            className={cn(OP_BTN_CLASS, 'relative')}
            title="退格"
            aria-label="退格"
          >
            <Delete className="stroke-1.8 size-4.5" />
            {resolvedShowContinue && (
              <span
                aria-hidden="true"
                className="pointer-events-none absolute right-1.5 bottom-1 font-mono text-[8px] leading-none font-bold text-(--ink-faint)"
              >
                C
              </span>
            )}
          </button>
        )}

        {renderKeyCell(
          createSubmitHandlers('submit-confirm', false),
          <button
            type="button"
            onClick={createSubmitClick('submit-confirm', false)}
            disabled={isSubmitting}
            className={SUBMIT_BTN_CLASS}
          >
            {resolvedConfirmLabel}
          </button>,
          !isSubmitting
        )}
      </div>
      {includeSafeBottom && (
        <div className="keypad-safe-bottom h-(--safe-bottom) w-full bg-(--paper-sheet)" />
      )}
    </div>
  );
};

export default TransactionKeypad;
