import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { VoucherPreviewModal } from '../../src/components/ledger/VoucherPreviewModal';
import type { VoucherAttachment } from '../../src/types/transaction';

describe('VoucherPreviewModal (TDD)', () => {
  const originalCloseWatcher = window.CloseWatcher;

  const mockVoucher: VoucherAttachment = {
    attachmentId: 'att_1',
    name: 'receipt_01.jpg',
    size: '128 KB',
    mimeType: 'image/jpeg',
    fileUrl: 'data:image/jpeg;base64,mockdata',
  };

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

  it('renders voucher details when voucher is provided', () => {
    render(<VoucherPreviewModal voucher={mockVoucher} onClose={vi.fn()} />);

    expect(screen.getByText('receipt_01.jpg')).toBeInTheDocument();
    expect(screen.getByText('128 KB')).toBeInTheDocument();
  });

  it('does not render when voucher is null', () => {
    const { container } = render(<VoucherPreviewModal voucher={null} onClose={vi.fn()} />);
    expect(container.firstChild).toBeNull();
  });
});
