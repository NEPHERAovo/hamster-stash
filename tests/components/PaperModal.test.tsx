import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import React from 'react';
import { PaperModal } from '../../src/components/ui/PaperModal';

describe('PaperModal Component (TDD)', () => {
  const originalCloseWatcher = window.CloseWatcher;

  beforeEach(() => {
    vi.restoreAllMocks();
    delete (window as unknown as { CloseWatcher?: unknown }).CloseWatcher;
  });

  afterEach(() => {
    if (originalCloseWatcher) {
      window.CloseWatcher = originalCloseWatcher;
    } else {
      delete (window as unknown as { CloseWatcher?: unknown }).CloseWatcher;
    }
  });

  it('renders title, handle, and content when isOpen is true', () => {
    render(
      <PaperModal isOpen={true} onClose={vi.fn()} title="测试弹窗">
        <div>弹窗内容测试</div>
      </PaperModal>
    );

    expect(screen.getByText('测试弹窗')).toBeInTheDocument();
    expect(screen.getByText('弹窗内容测试')).toBeInTheDocument();
  });

  it('does not render when isOpen is false', () => {
    render(
      <PaperModal isOpen={false} onClose={vi.fn()} title="测试弹窗">
        <div>弹窗内容测试</div>
      </PaperModal>
    );

    expect(screen.queryByText('测试弹窗')).not.toBeInTheDocument();
  });

  it('triggers smooth close and calls onClose when clicking close button', () => {
    vi.useFakeTimers();
    const handleClose = vi.fn();

    render(
      <PaperModal isOpen={true} onClose={handleClose} title="测试弹窗">
        <div>内容</div>
      </PaperModal>
    );

    const closeBtn = screen.getByRole('button', { name: '关闭' });
    fireEvent.click(closeBtn);

    expect(handleClose).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(250);
    });

    expect(handleClose).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
