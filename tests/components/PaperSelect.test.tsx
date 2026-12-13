import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { PaperSelect } from '../../src/components/ui/PaperSelect';

describe('PaperSelect', () => {
  it('renders with options and shows selected value', () => {
    const handleChange = vi.fn();

    render(
      <PaperSelect
        value="opt2"
        onChange={handleChange}
        options={[
          { value: 'opt1', label: '选项一' },
          { value: 'opt2', label: '选项二' },
          { value: 'opt3', label: '选项三' },
        ]}
      />
    );

    expect(screen.getByRole('combobox')).toHaveValue('opt2');
    // The combobox button should display the selected label
    expect(screen.getByRole('combobox').textContent).toContain('选项二');
  });

  it('renders with option children and extracts labels and values', () => {
    const handleChange = vi.fn();

    render(
      <PaperSelect value="banana" onChange={handleChange}>
        <option value="apple">苹果</option>
        <option value="banana">香蕉</option>
        <option value="orange">橙子</option>
      </PaperSelect>
    );

    expect(screen.getByRole('combobox').textContent).toContain('香蕉');
    expect(screen.getByRole('combobox')).toHaveValue('banana');
  });

  it('opens popup when clicked and allows selecting an option', () => {
    const handleChange = vi.fn();

    render(
      <PaperSelect
        value="apple"
        onChange={handleChange}
        options={[
          { value: 'apple', label: '苹果' },
          { value: 'banana', label: '香蕉' },
        ]}
      />
    );

    const combobox = screen.getByRole('combobox');
    fireEvent.click(combobox);

    // Listbox should be visible
    expect(screen.getByRole('listbox')).toBeInTheDocument();

    const bananaOption = screen.getByRole('option', { name: '香蕉' });
    fireEvent.click(bananaOption);

    expect(handleChange).toHaveBeenCalled();
    const [event, val] = handleChange.mock.calls[0];
    expect(event.target.value).toBe('banana');
    expect(val).toBe('banana');
  });

  it('does not open when disabled', () => {
    render(
      <PaperSelect
        disabled={true}
        value="opt1"
        options={[{ value: 'opt1', label: '选项一' }]}
      />
    );

    const combobox = screen.getByRole('combobox');
    fireEvent.click(combobox);

    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('displays shortLabel on trigger while listing full label and supports right-aligned xs pill', () => {
    const handleChange = vi.fn();
    vi.stubGlobal('innerWidth', 400);

    const { container } = render(
      <PaperSelect
        size="xs"
        popupAlign="right"
        popupMinWidth={170}
        containerClassName="w-auto shrink-0"
        value="date-desc"
        onChange={handleChange}
        options={[
          { value: 'date-desc', label: '按时间 · 从新到旧', shortLabel: '时间 ↓' },
          { value: 'cost-desc', label: '按费用 · 从高到低', shortLabel: '费用 ↓' },
        ]}
      />
    );

    const wrapper = container.firstElementChild as HTMLElement;
    vi.spyOn(wrapper, 'getBoundingClientRect').mockReturnValue({
      top: 100,
      bottom: 130,
      left: 310,
      right: 384,
      width: 74,
      height: 30,
      x: 310,
      y: 100,
      toJSON: () => {},
    });

    const combobox = screen.getByRole('combobox');
    expect(combobox.textContent).toContain('时间 ↓');
    expect(combobox.textContent).not.toContain('按时间 · 从新到旧');

    fireEvent.click(combobox);

    const listbox = screen.getByRole('listbox');
    expect(listbox.style.left).toBe('214px');
    expect(screen.getByRole('option', { name: '按费用 · 从高到低' })).toBeInTheDocument();
  });
});