import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { DataManageSubPage } from '../../src/components/settings/DataManageSubPage';
import { dataLifecycleService } from '../../src/domain/data/dataLifecycleService';

vi.mock('../../src/components/settings/WebDavSyncSection', () => ({
  WebDavSyncSection: () => <div data-testid="mock-cloud-sync">云端同步组件</div>,
}));

describe('DataManageSubPage', () => {
  it('renders cloud sync section and distinct backup and import options', () => {
    const handleOpenImport = vi.fn();
    render(<DataManageSubPage onOpenImport={handleOpenImport} />);

    expect(screen.getByTestId('mock-cloud-sync')).toBeInTheDocument();
    expect(screen.getByText('完整备份与恢复')).toBeInTheDocument();
    expect(screen.getByText('导出完整备份')).toBeInTheDocument();
    expect(screen.getByText('恢复完整备份')).toBeInTheDocument();
    expect(screen.getAllByText('JSON').length).toBe(2);
    expect(screen.getByText('账目导入与导出')).toBeInTheDocument();
    expect(screen.getByText('导入账本')).toBeInTheDocument();
    expect(screen.getByText('导出账本')).toBeInTheDocument();
    expect(screen.getByText('CSV / XLSX')).toBeInTheDocument();
    expect(screen.getByText('CSV')).toBeInTheDocument();

    fireEvent.click(screen.getByText('导入账本'));
    expect(handleOpenImport).toHaveBeenCalledTimes(1);
  });

  it('exports json backup directly without intermediate confirmation modal', async () => {
    const exportSpy = vi.spyOn(dataLifecycleService, 'exportData').mockResolvedValue({
      version: '4.0.0',
      exportedAt: '2026-11-30T10:00:00.000Z',
      transactions: [],
      accounts: [],
      categories: [],
      settings: {},
    });
    const origCreateObjectURL = URL.createObjectURL;
    const origRevokeObjectURL = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:mock');
    URL.revokeObjectURL = vi.fn();
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    render(<DataManageSubPage />);

    fireEvent.click(screen.getByText('导出完整备份'));

    await waitFor(() => {
      expect(exportSpy).toHaveBeenCalledTimes(1);
      expect(clickSpy).toHaveBeenCalledTimes(1);
    });

    exportSpy.mockRestore();
    clickSpy.mockRestore();
    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
  });
});
