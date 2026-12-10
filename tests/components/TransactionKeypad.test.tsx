import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { TransactionKeypad } from '../../src/components/ledger/TransactionKeypad';

describe('TransactionKeypad', () => {
  it('triggers onDigit callback with telephone layout (1-2-3 top, 7-8-9 bottom) and h-13 sizing', () => {
    const handleDigit = vi.fn();
    render(
      <TransactionKeypad
        onDigit={handleDigit}
        onOperator={vi.fn()}
        onBackspace={vi.fn()}
        onClear={vi.fn()}
        onSubmit={vi.fn()}
      />
    );

    const btn1 = screen.getByRole('button', { name: '1' });
    const btn2 = screen.getByRole('button', { name: '2' });
    const btnDot = screen.getByRole('button', { name: '.' });

    expect(btn1.className).toContain('h-13');
    expect(btn2.className).toContain('h-13');

    fireEvent.click(btn1);
    fireEvent.click(btn2);
    fireEvent.click(btnDot);

    expect(handleDigit).toHaveBeenCalledWith('1');
    expect(handleDigit).toHaveBeenCalledWith('2');
    expect(handleDigit).toHaveBeenCalledWith('.');
    expect(handleDigit).toHaveBeenCalledTimes(3);
  });

  it('triggers dual operators (+ / × and − / ÷), backspace, and submit callbacks', () => {
    const handleOperator = vi.fn();
    const handleBackspace = vi.fn();
    const handleSubmit = vi.fn();

    render(
      <TransactionKeypad
        onDigit={vi.fn()}
        onOperator={handleOperator}
        onBackspace={handleBackspace}
        onClear={vi.fn()}
        onSubmit={handleSubmit}
        hasOperator={false}
      />
    );

    fireEvent.click(screen.getByTitle('加法与乘法运算'));
    expect(handleOperator).toHaveBeenCalledWith('add-mul');

    fireEvent.click(screen.getByTitle('减法与除法运算'));
    expect(handleOperator).toHaveBeenCalledWith('sub-div');

    fireEvent.click(screen.getByTitle('退格'));
    expect(handleBackspace).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: '完成' }));
    expect(handleSubmit).toHaveBeenCalledWith(false);

    fireEvent.click(screen.getByTitle('保存并继续记录下一笔'));
    expect(handleSubmit).toHaveBeenCalledWith(true);
  });

  it('never displays equal button even when hasOperator is true, submitting directly', () => {
    const handleSubmit = vi.fn();
    const handleClear = vi.fn();

    render(
      <TransactionKeypad
        onDigit={vi.fn()}
        onOperator={vi.fn()}
        onBackspace={vi.fn()}
        onClear={handleClear}
        onSubmit={handleSubmit}
        hasOperator={true}
        isEditing={true}
      />
    );

    // No equal button should be rendered
    expect(screen.queryByTitle('计算结果')).not.toBeInTheDocument();
    expect(screen.queryByText('=')).not.toBeInTheDocument();

    // Editing mode displays 保存 and C
    fireEvent.click(screen.getByRole('button', { name: '保存' }));
    expect(handleSubmit).toHaveBeenCalledWith(false);

    fireEvent.click(screen.getByTitle('清空重置'));
    expect(handleClear).toHaveBeenCalledTimes(1);
  });

  it('places 再记一笔 before 退格 in the grid and clears on long-press without triggering backspace', () => {
    vi.useFakeTimers();
    const handleBackspace = vi.fn();
    const handleClear = vi.fn();

    render(
      <TransactionKeypad
        onDigit={vi.fn()}
        onOperator={vi.fn()}
        onBackspace={handleBackspace}
        onClear={handleClear}
        onSubmit={vi.fn()}
      />
    );

    const buttons = screen.getAllByRole('button');
    const continueBtn = screen.getByTitle('保存并继续记录下一笔');
    const deleteBtn = screen.getByTitle('退格');
    expect(buttons.indexOf(continueBtn)).toBeLessThan(buttons.indexOf(deleteBtn));

    fireEvent.pointerDown(deleteBtn);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    fireEvent.pointerUp(deleteBtn);
    fireEvent.click(deleteBtn);

    expect(handleClear).toHaveBeenCalledTimes(1);
    expect(handleBackspace).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it('isolates keypad from sheet drag gestures and disables browser pan gestures', () => {
    const { container } = render(
      <TransactionKeypad
        onDigit={vi.fn()}
        onOperator={vi.fn()}
        onBackspace={vi.fn()}
        onClear={vi.fn()}
        onSubmit={vi.fn()}
      />
    );

    const keypadRoot = container.querySelector('.keypad-container');
    const keypadTray = container.querySelector('.keypad-tray');
    expect(keypadRoot?.getAttribute('data-sheet-no-drag')).toBe('true');
    expect(keypadTray?.className).toContain('touch-none');
  });

  it('triggers digits immediately on pointerDown (including multi-finger rollover) and deduplicates trailing click', () => {
    const handleDigit = vi.fn();
    render(
      <TransactionKeypad
        onDigit={handleDigit}
        onOperator={vi.fn()}
        onBackspace={vi.fn()}
        onClear={vi.fn()}
        onSubmit={vi.fn()}
      />
    );

    const btn1 = screen.getByRole('button', { name: '1' });
    const btn2 = screen.getByRole('button', { name: '2' });

    fireEvent.pointerDown(btn1, { pointerId: 1, pointerType: 'touch' });
    fireEvent.pointerDown(btn2, { pointerId: 2, pointerType: 'touch' });
    fireEvent.pointerUp(btn1, { pointerId: 1, pointerType: 'touch' });
    fireEvent.click(btn1);
    fireEvent.pointerUp(btn2, { pointerId: 2, pointerType: 'touch' });
    fireEvent.click(btn2);

    expect(handleDigit).toHaveBeenCalledTimes(2);
    expect(handleDigit).toHaveBeenNthCalledWith(1, '1');
    expect(handleDigit).toHaveBeenNthCalledWith(2, '2');
  });

  it('handles rapid backspace pointer taps even when synthetic clicks are suppressed and cancels on far drag', () => {
    const handleBackspace = vi.fn();
    render(
      <TransactionKeypad
        onDigit={vi.fn()}
        onOperator={vi.fn()}
        onBackspace={handleBackspace}
        onClear={vi.fn()}
        onSubmit={vi.fn()}
      />
    );

    const deleteBtn = screen.getByTitle('退格');

    fireEvent.pointerDown(deleteBtn, { pointerId: 1, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(deleteBtn, { pointerId: 1, clientX: 14, clientY: 14 });
    fireEvent.pointerDown(deleteBtn, { pointerId: 2, clientX: 10, clientY: 10 });
    fireEvent.pointerUp(deleteBtn, { pointerId: 2, clientX: 12, clientY: 12 });
    fireEvent.click(deleteBtn);

    expect(handleBackspace).toHaveBeenCalledTimes(2);

    fireEvent.pointerDown(deleteBtn, { pointerId: 3, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(deleteBtn, { pointerId: 3, clientX: 10, clientY: 70 });
    fireEvent.pointerUp(deleteBtn, { pointerId: 3, clientX: 10, clientY: 70 });

    expect(handleBackspace).toHaveBeenCalledTimes(2);
  });

  it('suppresses Android native long-press touchstart/contextmenu and handles pointer submit with slide-off cancel', () => {
    const handleSubmit = vi.fn();
    const { container } = render(
      <TransactionKeypad
        onDigit={vi.fn()}
        onOperator={vi.fn()}
        onBackspace={vi.fn()}
        onClear={vi.fn()}
        onSubmit={handleSubmit}
      />
    );

    const keypadRoot = container.querySelector('.keypad-container')!;
    const touchEvt = new Event('touchstart', { bubbles: true, cancelable: true });
    keypadRoot.dispatchEvent(touchEvt);
    expect(touchEvt.defaultPrevented).toBe(true);

    const ctxEvt = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    keypadRoot.dispatchEvent(ctxEvt);
    expect(ctxEvt.defaultPrevented).toBe(true);

    const submitBtn = screen.getByRole('button', { name: '完成' });
    vi.spyOn(submitBtn, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 100,
      bottom: 52,
      width: 100,
      height: 52,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    fireEvent.pointerDown(submitBtn, { pointerId: 1, clientX: 50, clientY: 25 });
    fireEvent.pointerUp(submitBtn, { pointerId: 1, clientX: 200, clientY: 25 });
    expect(handleSubmit).not.toHaveBeenCalled();

    fireEvent.pointerDown(submitBtn, { pointerId: 2, clientX: 50, clientY: 25 });
    fireEvent.pointerUp(submitBtn, { pointerId: 2, clientX: 52, clientY: 26 });
    fireEvent.click(submitBtn);
    expect(handleSubmit).toHaveBeenCalledTimes(1);
    expect(handleSubmit).toHaveBeenCalledWith(false);
  });

  it('renders transparent native switch overlays on iOS Safari without preventing touchstart', () => {
    const originalVibrate = navigator.vibrate;
    const originalUserAgent = navigator.userAgent;

    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    Object.defineProperty(navigator, 'userAgent', {
      configurable: true,
      value: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
    });

    try {
      const handleDigit = vi.fn();
      const handleSubmit = vi.fn();
      const { container } = render(
        <TransactionKeypad
          onDigit={handleDigit}
          onOperator={vi.fn()}
          onBackspace={vi.fn()}
          onClear={vi.fn()}
          onSubmit={handleSubmit}
        />
      );

      const switchInputs = container.querySelectorAll('input[type="checkbox"][switch]');
      expect(switchInputs.length).toBe(16);

      const keypadRoot = container.querySelector('.keypad-container')!;
      const touchEvt = new Event('touchstart', { bubbles: true, cancelable: true });
      keypadRoot.dispatchEvent(touchEvt);
      expect(touchEvt.defaultPrevented).toBe(false);

      const firstOverlay = switchInputs[0];
      fireEvent.pointerDown(firstOverlay, { pointerId: 1, pointerType: 'touch' });
      expect(handleDigit).toHaveBeenCalledWith('1');

      const submitOverlay = switchInputs[switchInputs.length - 1];
      fireEvent.pointerDown(submitOverlay, { pointerId: 2, pointerType: 'touch' });
      fireEvent.pointerUp(submitOverlay, { pointerId: 2, pointerType: 'touch' });
      expect(handleSubmit).not.toHaveBeenCalled();
      fireEvent.click(submitOverlay);
      expect(handleSubmit).toHaveBeenCalledTimes(1);
      expect(handleSubmit).toHaveBeenCalledWith(false);
    } finally {
      Object.defineProperty(navigator, 'vibrate', {
        configurable: true,
        writable: true,
        value: originalVibrate,
      });
      Object.defineProperty(navigator, 'userAgent', {
        configurable: true,
        value: originalUserAgent,
      });
    }
  });
});
