import React, { useRef, useState } from 'react';
import {
  FileCsvIcon as FileSpreadsheet,
  UploadSimpleIcon as UploadSimple,
  DownloadSimpleIcon as DownloadSimple,
  ClockCounterClockwiseIcon as RestoreIcon,
} from '@phosphor-icons/react';
import { dataLifecycleService } from '../../domain/data/dataLifecycleService';
import type { ExportData } from '../../types/adapter';
import { reloadAllDomainStores } from '../../stores/appCoordinator';
import { toast } from '../../stores/useToastStore';
import { confirmAction } from '../../stores/useConfirmStore';
import { SettingSection, SettingRow } from '../ui/SettingList';
import { ExportCsvModal } from './ExportCsvModal';
import { WebDavSyncSection } from './WebDavSyncSection';
import { todayDate } from '../../utils/date';

export interface DataManageSubPageProps {
  onOpenImport?: () => void;
}

export const DataManageSubPage: React.FC<DataManageSubPageProps> = ({
  onOpenImport,
}) => {
  const jsonFileInputRef = useRef<HTMLInputElement>(null);

  const [isExportCsvOpen, setIsExportCsvOpen] = useState(false);
  const [isExportingBackup, setIsExportingBackup] = useState(false);
  const [isRestoringBackup, setIsRestoringBackup] = useState(false);

  const handleExportJson = async () => {
    if (isExportingBackup) return;
    setIsExportingBackup(true);
    try {
      const exportData = await dataLifecycleService.exportData();
      const jsonStr = JSON.stringify(exportData, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `HamsterStash_backup_${todayDate()}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('JSON 备份导出成功');
    } catch {
      toast.error('导出 JSON 备份失败');
    } finally {
      setIsExportingBackup(false);
    }
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || isRestoringBackup) return;

    try {
      const text = await file.text();
      const data = JSON.parse(text) as ExportData;
      if (!Array.isArray(data.transactions) || !Array.isArray(data.accounts)) {
        throw new Error('无效的备份文件结构');
      }

      const confirmed = await confirmAction({
        title: '确认覆盖恢复备份',
        message: `将从「${file.name}」恢复 ${data.transactions.length} 笔流水与 ${data.accounts.length} 个账户，并覆盖当前本地账本数据，此操作不可撤销。`,
        confirmText: '确认覆盖恢复',
        cancelText: '取消',
        isDestructive: true,
      });

      if (!confirmed) return;

      setIsRestoringBackup(true);
      await dataLifecycleService.restoreBackup(data);
      await reloadAllDomainStores({ includeSettings: true, syncPlugins: true });

      toast.success('JSON 数据恢复成功');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '恢复备份数据失败');
    } finally {
      setIsRestoringBackup(false);
      if (jsonFileInputRef.current) jsonFileInputRef.current.value = '';
    }
  };

  return (
    <div className="w-full space-y-4 px-4 pt-2 pb-12 select-none">
      <WebDavSyncSection />

      <SettingSection title="完整备份与恢复">
        <SettingRow
          icon={<DownloadSimple className="stroke-1.75 size-3.5" />}
          title="导出完整备份"
          value={<span>{isExportingBackup ? '导出中...' : 'JSON'}</span>}
          onClick={() => void handleExportJson()}
        />
        <SettingRow
          icon={<RestoreIcon className="stroke-1.75 size-3.5" />}
          title="恢复完整备份"
          value={<span>{isRestoringBackup ? '恢复中...' : 'JSON'}</span>}
          danger
          onClick={() => {
            if (!isRestoringBackup) {
              jsonFileInputRef.current?.click();
            }
          }}
        />
        <input
          ref={jsonFileInputRef}
          type="file"
          accept=".json"
          onChange={handleImportJson}
          className="hidden"
        />
      </SettingSection>

      <SettingSection title="账目导入与导出">
        <SettingRow
          icon={<UploadSimple className="stroke-1.75 size-3.5" />}
          title="导入账本"
          value={<span>CSV · XLSX</span>}
          onClick={onOpenImport}
          chevron
        />
        <SettingRow
          icon={<FileSpreadsheet className="stroke-1.75 size-3.5" />}
          title="导出账本"
          value={<span>CSV</span>}
          onClick={() => setIsExportCsvOpen(true)}
          chevron
        />
      </SettingSection>

      <ExportCsvModal
        isOpen={isExportCsvOpen}
        onClose={() => setIsExportCsvOpen(false)}
      />
    </div>
  );
};

export default DataManageSubPage;
