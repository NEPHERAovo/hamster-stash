import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { CaretDownIcon as CaretDown, CheckIcon as Check } from '@phosphor-icons/react';
import { cn } from '../../utils/cn';
import { useCloseWatcher } from '../../hooks/useCloseWatcher';

export interface PaperSelectOption {
  value: string;
  label: string;
  shortLabel?: string;
  icon?: React.ReactNode;
  disabled?: boolean;
  group?: string;
  isHeader?: boolean;
}

export interface PaperSelectProps
  extends Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'size' | 'onChange'> {
  options?: PaperSelectOption[];
  value?: string;
  onChange?: (event: React.ChangeEvent<HTMLSelectElement>, value?: string) => void;
  placeholder?: string;
  size?: 'xs' | 'sm' | 'md';
  variant?: 'sunken' | 'surface';
  popupAlign?: 'left' | 'right';
  popupMinWidth?: number;
  containerClassName?: string;
  buttonClassName?: string;
}

function getReactNodeText(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(getReactNodeText).join('');
  }
  if (React.isValidElement(node)) {
    const props = node.props as { children?: React.ReactNode };
    return getReactNodeText(props.children);
  }
  return '';
}

export const PaperSelect = React.forwardRef<HTMLSelectElement, PaperSelectProps>(
  (
    {
      className,
      buttonClassName,
      containerClassName,
      children,
      disabled,
      size = 'md',
      variant = 'sunken',
      popupAlign = 'left',
      popupMinWidth = 160,
      options,
      value,
      onChange,
      placeholder,
      id,
      'aria-label': ariaLabel,
      'aria-labelledby': ariaLabelledBy,
      ...props
    },
    ref
  ) => {
    const [isOpen, setIsOpen] = useState(false);
    const [highlightedIdx, setHighlightedIdx] = useState(-1);
    const [placement, setPlacement] = useState<'bottom' | 'top'>('bottom');
    const [maxListHeight, setMaxListHeight] = useState<number>(260);
    const [popupCoords, setPopupCoords] = useState<{
      top?: number;
      bottom?: number;
      left: number;
      width: number;
    }>({ left: 0, width: 0 });
    const containerRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const popupRef = useRef<HTMLDivElement>(null);
    const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);

    const parsedOptions = useMemo<PaperSelectOption[]>(() => {
      if (options && options.length > 0) return options;

      const list: PaperSelectOption[] = [];

      const processNode = (node: React.ReactNode) => {
        React.Children.forEach(node, (child) => {
          if (!React.isValidElement(child)) return;

          const childProps = child.props as {
            value?: string;
            label?: string;
            children?: React.ReactNode;
            disabled?: boolean;
          };

          if (child.type === React.Fragment) {
            processNode(childProps.children);
            return;
          }

          if (
            child.type === 'optgroup' ||
            (childProps.label && childProps.children && childProps.value === undefined)
          ) {
            if (childProps.label) {
              list.push({
                value: `__group_${childProps.label}`,
                label: childProps.label,
                isHeader: true,
                disabled: true,
              });
            }
            processNode(childProps.children);
            return;
          }

          const val = childProps.value !== undefined ? String(childProps.value) : '';
          const text = getReactNodeText(childProps.children);
          const lbl = text || val;
          list.push({
            value: val,
            label: lbl,
            disabled: childProps.disabled,
          });
        });
      };

      processNode(children);
      return list;
    }, [options, children]);

    const selectedOption = useMemo(() => {
      return parsedOptions.find((opt) => !opt.isHeader && opt.value === String(value));
    }, [parsedOptions, value]);

    const selectableIndices = useMemo(
      () =>
        parsedOptions.reduce<number[]>((acc, opt, idx) => {
          if (!opt.isHeader && !opt.disabled) acc.push(idx);
          return acc;
        }, []),
      [parsedOptions]
    );

    const displayLabel = useMemo(() => {
      if (selectedOption) return selectedOption.shortLabel || selectedOption.label;
      return placeholder ?? '请选择';
    }, [selectedOption, placeholder]);

    const updatePlacement = useCallback(() => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const viewportHeight = window.innerHeight;
      const viewportWidth = window.innerWidth;
      const spaceBelow = viewportHeight - rect.bottom - 12;
      const spaceAbove = rect.top - 12;

      const isTop = spaceBelow < 180 && spaceAbove > spaceBelow;
      const nextPlacement: 'bottom' | 'top' = isTop ? 'top' : 'bottom';
      const nextMaxHeight = Math.min(260, Math.max(100, Math.floor(isTop ? spaceAbove : spaceBelow)));

      setPlacement(nextPlacement);
      setMaxListHeight(nextMaxHeight);

      const targetWidth = Math.max(rect.width, popupMinWidth);
      const preferredLeft = popupAlign === 'right' ? rect.right - targetWidth : rect.left;
      const left = Math.max(8, Math.min(preferredLeft, viewportWidth - targetWidth - 8));

      if (nextPlacement === 'top') {
        setPopupCoords({
          bottom: viewportHeight - rect.top + 4,
          left,
          width: targetWidth,
        });
      } else {
        setPopupCoords({
          top: rect.bottom + 4,
          left,
          width: targetWidth,
        });
      }
    }, [popupAlign, popupMinWidth]);

    const openMenu = () => {
      if (disabled) return;
      updatePlacement();
      const selectedIdx = parsedOptions.findIndex(
        (opt) => !opt.isHeader && !opt.disabled && opt.value === String(value)
      );
      setHighlightedIdx(selectedIdx >= 0 ? selectedIdx : (selectableIndices[0] ?? -1));
      setIsOpen(true);
    };

    const toggleOpen = () => {
      if (disabled) return;
      if (!isOpen) {
        openMenu();
        return;
      }
      setIsOpen(false);
    };

    const handleSelect = (val: string) => {
      setIsOpen(false);
      if (onChange) {
        const fakeEvent = {
          target: { value: val, name: props.name },
          currentTarget: { value: val, name: props.name },
        } as React.ChangeEvent<HTMLSelectElement>;
        onChange(fakeEvent, val);
      }
    };

    const moveHighlight = (step: 1 | -1) => {
      if (selectableIndices.length === 0) return;
      const curPos = selectableIndices.indexOf(highlightedIdx);
      let nextPos: number;
      if (curPos < 0) {
        nextPos = step === 1 ? 0 : selectableIndices.length - 1;
      } else {
        nextPos = (curPos + step + selectableIndices.length) % selectableIndices.length;
      }
      setHighlightedIdx(selectableIndices[nextPos]);
    };

    const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
      if (disabled) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (!isOpen) {
          openMenu();
        } else {
          moveHighlight(1);
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (!isOpen) {
          openMenu();
        } else {
          moveHighlight(-1);
        }
      } else if (e.key === 'Home' && isOpen && selectableIndices.length > 0) {
        e.preventDefault();
        setHighlightedIdx(selectableIndices[0]);
      } else if (e.key === 'End' && isOpen && selectableIndices.length > 0) {
        e.preventDefault();
        setHighlightedIdx(selectableIndices[selectableIndices.length - 1]);
      } else if ((e.key === 'Enter' || e.key === ' ') && isOpen) {
        e.preventDefault();
        const opt = parsedOptions[highlightedIdx];
        if (opt && !opt.isHeader && !opt.disabled) {
          handleSelect(opt.value);
        }
      } else if (e.key === 'Escape' && isOpen) {
        e.preventDefault();
        setIsOpen(false);
      }
    };

    useCloseWatcher({
      isOpen,
      onClose: () => setIsOpen(false),
    });

    useEffect(() => {
      if (!isOpen) return;
      updatePlacement();

      const handleClickOutside = (e: MouseEvent | TouchEvent) => {
        const target = e.target as Node;
        if (
          (containerRef.current && containerRef.current.contains(target)) ||
          (popupRef.current && popupRef.current.contains(target))
        ) {
          return;
        }
        setIsOpen(false);
      };

      let rafId: number | null = null;
      const schedulePlacement = () => {
        if (rafId !== null) return;
        rafId = requestAnimationFrame(() => {
          rafId = null;
          updatePlacement();
        });
      };

      const handleScrollOrResize = (e: Event) => {
        if (
          e.type === 'scroll' &&
          e.target instanceof Node &&
          popupRef.current?.contains(e.target)
        ) {
          return;
        }
        schedulePlacement();
      };

      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('touchstart', handleClickOutside);
      window.addEventListener('resize', handleScrollOrResize);
      window.addEventListener('scroll', handleScrollOrResize, true);

      return () => {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
        }
        document.removeEventListener('mousedown', handleClickOutside);
        document.removeEventListener('touchstart', handleClickOutside);
        window.removeEventListener('resize', handleScrollOrResize);
        window.removeEventListener('scroll', handleScrollOrResize, true);
      };
    }, [isOpen, updatePlacement]);

    useEffect(() => {
      if (!isOpen || highlightedIdx < 0) return;
      const el = optionRefs.current[highlightedIdx];
      el?.scrollIntoView?.({ block: 'nearest' });
    }, [isOpen, highlightedIdx]);

    const sizeStyles = {
      xs: 'h-7.5 gap-1 px-2 font-sans text-xs font-medium',
      sm: 'h-8 px-2.5 font-mono text-xs',
      md: 'h-10 px-3 font-mono text-sm',
    };

    const variantStyles = {
      sunken:
        'bg-(--paper-sunken) border-(--rule-hairline) hover:border-(--border-strong)',
      surface:
        'bg-(--paper-sheet) border-(--rule-hairline) shadow-2xs hover:border-(--border-strong)',
    };

    return (
      <div
        ref={containerRef}
        className={cn('relative w-full select-none', containerClassName)}
      >
        <select
          ref={ref}
          aria-hidden="true"
          tabIndex={-1}
          className="sr-only"
          value={value}
          onChange={onChange as React.ChangeEventHandler<HTMLSelectElement>}
          name={props.name}
          disabled={disabled}
        >
          {parsedOptions
            .filter((opt) => !opt.isHeader)
            .map((opt) => (
              <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                {opt.label}
              </option>
            ))}
        </select>

        <button
          ref={triggerRef}
          id={id}
          type="button"
          role="combobox"
          value={value}
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy}
          aria-expanded={isOpen}
          aria-haspopup="listbox"
          disabled={disabled}
          onClick={toggleOpen}
          onKeyDown={handleTriggerKeyDown}
          className={cn(
            'flex w-full cursor-pointer items-center justify-between rounded-(--input-radius) border text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-accent)',
            sizeStyles[size],
            variantStyles[variant],
            disabled && 'cursor-not-allowed opacity-50',
            buttonClassName,
            className
          )}
        >
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            {selectedOption?.icon}
            <span
              className={cn(
                'truncate',
                selectedOption
                  ? 'text-(--ink-primary)'
                  : 'text-(--ink-tertiary)'
              )}
            >
              {displayLabel}
            </span>
          </span>
          <CaretDown
            className={cn(
              'size-3.5 shrink-0 stroke-2 text-(--ink-tertiary) transition-transform duration-200',
              isOpen && 'rotate-180 text-(--ink-primary)'
            )}
          />
        </button>

        {isOpen &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              ref={popupRef}
              role="listbox"
              data-placement={placement}
              style={{
                position: 'fixed',
                top: popupCoords.top !== undefined ? `${popupCoords.top}px` : undefined,
                bottom: popupCoords.bottom !== undefined ? `${popupCoords.bottom}px` : undefined,
                left: `${popupCoords.left}px`,
                width: `${popupCoords.width}px`,
                maxHeight: `${maxListHeight}px`,
              }}
              className={cn(
                'paper-card liquid-select-menu fixed z-100 overflow-y-auto rounded-(--radius-sm) border border-(--rule-hairline) bg-(--paper-sheet) p-1 shadow-xl select-none',
                placement === 'top' ? 'bottom-full' : 'top-full'
              )}
            >
              {parsedOptions.length === 0 ? (
                <div className="px-2.5 py-2 text-center font-mono text-xs text-(--ink-tertiary)">
                  暂无可选项
                </div>
              ) : (
                parsedOptions.map((opt, idx) => {
                  if (opt.isHeader) {
                    return (
                      <div
                        key={opt.value}
                        role="presentation"
                        className="px-2.5 pt-2 pb-1 text-[10px] font-bold tracking-wider text-(--ink-tertiary) select-none"
                      >
                        {opt.label}
                      </div>
                    );
                  }

                  const isSelected = opt.value === String(value);
                  const isHighlighted = idx === highlightedIdx;
                  let optionToneClass =
                    'text-(--ink-secondary) hover:bg-(--paper-sunken)/70 hover:text-(--ink-primary)';
                  if (isSelected) {
                    optionToneClass = 'bg-(--paper-sunken) font-semibold text-(--ink-primary)';
                  } else if (isHighlighted) {
                    optionToneClass = 'bg-(--paper-sunken)/70 text-(--ink-primary)';
                  }
                  return (
                    <button
                      key={opt.value}
                      ref={(el) => {
                        optionRefs.current[idx] = el;
                      }}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      disabled={opt.disabled}
                      onMouseEnter={() => setHighlightedIdx(idx)}
                      onClick={() => handleSelect(opt.value)}
                      className={cn(
                        'flex w-full cursor-pointer items-center justify-between rounded-(--radius-xs) px-2.5 py-2 font-mono text-xs transition-colors',
                        optionToneClass,
                        opt.disabled && 'pointer-events-none opacity-40'
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-1.5 truncate">
                        {opt.icon}
                        <span className="truncate">{opt.label}</span>
                      </span>
                      {isSelected && (
                        <Check className="size-3.5 shrink-0 stroke-2 text-(--ink-primary)" />
                      )}
                    </button>
                  );
                })
              )}
            </div>,
            document.body
          )}
      </div>
    );
  }
);

PaperSelect.displayName = 'PaperSelect';

export default PaperSelect;