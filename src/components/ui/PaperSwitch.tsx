import React, { useRef, useState } from 'react';
import { cn } from '../../utils/cn';

export interface PaperSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  title?: string;
  id?: string;
  className?: string;
  'aria-label'?: string;
  'aria-checked'?: boolean;
}

export const PaperSwitch: React.FC<PaperSwitchProps> = ({
  checked,
  onChange,
  disabled = false,
  title,
  id,
  className,
  'aria-label': ariaLabel,
}) => {
  const btnRef = useRef<HTMLButtonElement>(null);
  const pointerIdRef = useRef<number | null>(null);
  const startXRef = useRef(0);
  const isDraggingRef = useRef(false);
  const suppressClickRef = useRef(false);
  const [isPressed, setIsPressed] = useState(false);
  const [dragChecked, setDragChecked] = useState<boolean | null>(null);

  const visualChecked = dragChecked !== null ? dragChecked : checked;

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled) return;
    pointerIdRef.current = e.pointerId;
    startXRef.current = e.clientX;
    isDraggingRef.current = false;
    suppressClickRef.current = false;
    setIsPressed(true);
    try {
      btnRef.current?.setPointerCapture(e.pointerId);
    } catch {
      void 0;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled || pointerIdRef.current !== e.pointerId) return;
    const dx = e.clientX - startXRef.current;
    if (!isDraggingRef.current && Math.abs(dx) > 5) {
      isDraggingRef.current = true;
      suppressClickRef.current = true;
    }
    if (!isDraggingRef.current) return;
    const rect = btnRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const ratio = (e.clientX - rect.left) / rect.width;
    setDragChecked(ratio >= 0.5);
  };

  const finishPointer = (e: React.PointerEvent<HTMLButtonElement>, commit: boolean) => {
    if (pointerIdRef.current !== e.pointerId) return;
    try {
      if (btnRef.current?.hasPointerCapture(e.pointerId)) {
        btnRef.current.releasePointerCapture(e.pointerId);
      }
    } catch {
      void 0;
    }
    const wasDrag = isDraggingRef.current;
    const nextDragVal = dragChecked;
    pointerIdRef.current = null;
    isDraggingRef.current = false;
    setIsPressed(false);
    setDragChecked(null);

    if (commit && wasDrag && nextDragVal !== null && nextDragVal !== checked) {
      onChange(nextDragVal);
    }
  };

  return (
    <button
      ref={btnRef}
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      title={title || ariaLabel}
      disabled={disabled}
      data-checked={visualChecked}
      data-pressed={isPressed}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishPointer(e, true)}
      onPointerCancel={(e) => finishPointer(e, false)}
      onClick={() => {
        if (suppressClickRef.current) {
          suppressClickRef.current = false;
          return;
        }
        if (!disabled) {
          onChange(!checked);
        }
      }}
      className={cn(
        'liquid-switch relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-200 select-none',
        visualChecked
          ? 'border-(--color-income) bg-(--color-income)'
          : 'border-(--rule-hairline) bg-(--paper-sunken)',
        disabled && 'cursor-not-allowed opacity-40',
        className
      )}
      style={{ touchAction: 'none' }}
    >
      <span
        data-checked={visualChecked}
        data-pressed={isPressed}
        className={cn(
          'liquid-switch-thumb pointer-events-none absolute top-1/2 block size-3.5 -translate-y-1/2 rounded-full bg-(--paper-sheet) shadow-2xs transition-all duration-200',
          visualChecked ? 'left-[18px]' : 'left-0.5'
        )}
      />
    </button>
  );
};

export default PaperSwitch;
