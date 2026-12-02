import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { PaperBottomNav } from '../../src/components/layout/PaperBottomNav';
import { usePluginUIStore } from '../../src/core/plugin/SlotStore';

describe('PaperBottomNav component', () => {
  afterEach(() => {
    usePluginUIStore.setState({ navTabs: [] });
  });
  it('renders all builtin navigation tabs', () => {
    const handleTabChange = vi.fn();
    render(<PaperBottomNav currentTab="ledger" onTabChange={handleTabChange} />);

    expect(screen.getByText('账本')).toBeInTheDocument();
    expect(screen.getByText('统计')).toBeInTheDocument();
    expect(screen.getByText('资产')).toBeInTheDocument();
  });

  it('renders perforated vertical dashed divider lines between tabs', () => {
    const { container } = render(<PaperBottomNav currentTab="ledger" onTabChange={vi.fn()} />);

    const dividers = container.querySelectorAll('.border-dashed');
    expect(dividers.length).toBe(2);
  });

  it('invokes onTabChange when clicking a tab button', () => {
    const handleTabChange = vi.fn();
    render(<PaperBottomNav currentTab="ledger" onTabChange={handleTabChange} />);

    fireEvent.click(screen.getByText('统计'));
    expect(handleTabChange).toHaveBeenCalledWith('stats');
  });

  it('renders add button with dynamic title based on currentTab', () => {
    const handleAdd = vi.fn();
    const { rerender } = render(
      <PaperBottomNav
        currentTab="ledger"
        onTabChange={vi.fn()}
        showAddButton={true}
        onAddClick={handleAdd}
      />
    );
    expect(screen.getByTitle('记账')).toBeInTheDocument();

    usePluginUIStore.setState({
      navTabs: [
        {
          pluginId: 'owned-items',
          id: 'items',
          label: '物品',
          icon: 'package',
          order: 25,
          addAction: { title: '新建物品', modalId: 'item-form' },
          component: () => null,
        },
      ],
    });
    rerender(
      <PaperBottomNav
        currentTab="items"
        onTabChange={vi.fn()}
        showAddButton={true}
        onAddClick={handleAdd}
      />
    );
    expect(screen.getByTitle('新建物品')).toBeInTheDocument();

    rerender(
      <PaperBottomNav
        currentTab="assets"
        onTabChange={vi.fn()}
        showAddButton={true}
        onAddClick={handleAdd}
      />
    );
    expect(screen.getByTitle('新建账户')).toBeInTheDocument();
  });

  it('renders accent indicator bar for active tab with fade transition', () => {
    const { rerender } = render(<PaperBottomNav currentTab="ledger" onTabChange={vi.fn()} />);
    const bar = screen.getByTestId('paper-nav-active-bar');
    expect(bar).toBeInTheDocument();
    expect(bar.classList.contains('opacity-100')).toBe(true);

    rerender(<PaperBottomNav currentTab="stats" onTabChange={vi.fn()} />);
    const activeBar = screen.getByTestId('paper-nav-active-bar');
    expect(activeBar).toBeInTheDocument();
    expect(activeBar.classList.contains('opacity-100')).toBe(true);
  });
});
