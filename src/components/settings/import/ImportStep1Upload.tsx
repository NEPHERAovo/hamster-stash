import React, { useState } from 'react';
import {
  UploadSimpleIcon as FileUp,
  CheckIcon as Check,
  ArrowRightIcon as ArrowRight,
  SparkleIcon as Sparkles,
  SlidersIcon as Sliders,
  ChatCircleDotsIcon as ChatCircleDots,
  WalletIcon as Wallet,
  XIcon as X,
  SpinnerGapIcon as Spinner,
} from '@phosphor-icons/react';
import { PaperButton } from '../../ui/PaperButton';
import { PaperIconButton } from '../../ui/PaperIconButton';
import { PaperChip } from '../../ui/PaperChip';
import { IMPORT_PRESETS } from '../../../domain/import-export/importPresets';
import type { BillSource } from '../../../domain/import-export/billNormalizer';
import { cn } from '../../../utils/cn';

const PRESET_ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  wechat: ChatCircleDots,
  alipay: Wallet,
  elephant: Sparkles,
  standard: Sliders,
};

const SOURCE_LABEL_MAP: Record<BillSource, string> = {
  wechat: '微信账单',
  alipay: '支付宝账单',
  elephant: '小象记账',
  standard: '通用表格',
};

export interface ImportStep1UploadProps {
  selectedPresetId: string;
  detectedSource?: BillSource | null;
  onSelectPreset: (presetId: string) => void;
  rowCount: number;
  fileName: string;
  fileCount?: number;
  fileSizeStr: string;
  selectedFiles?: Array<{ name: string; size: number }>;
  isParsing?: boolean;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onFileChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onFilesDrop?: (files: File[]) => void;
  onRemoveFile?: (index: number) => void;
  onCancel: () => void;
  onNext: () => void;
}

export const ImportStep1Upload: React.FC<ImportStep1UploadProps> = ({
  selectedPresetId,
  detectedSource,
  onSelectPreset,
  rowCount,
  fileName,
  fileCount = 0,
  fileSizeStr,
  selectedFiles = [],
  isParsing = false,
  fileInputRef,
  onFileChange,
  onFilesDrop,
  onRemoveFile,
  onCancel,
  onNext,
}) => {
  const [isDragOver, setIsDragOver] = useState(false);
  const displayFileLabel = fileCount > 1 ? `已选 ${fileCount} 个文件` : fileName;

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!isDragOver) setIsDragOver(true);
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const droppedFiles = Array.from(e.dataTransfer.files ?? []);
    if (droppedFiles.length > 0) {
      onFilesDrop?.(droppedFiles);
    }
  };

  let dropZoneBorderClass =
    'border-(--rule-hairline) hover:border-(--ink-tertiary) hover:bg-(--paper-hover)/40';
  if (isDragOver) {
    dropZoneBorderClass = 'border-(--color-accent) bg-(--color-accent-bg)/40';
  } else if (fileName) {
    dropZoneBorderClass = 'border-(--color-income)';
  }

  let dropZoneContent: React.ReactNode;
  if (isParsing) {
    dropZoneContent = (
      <div className="space-y-2 py-2">
        <div className="mx-auto flex size-9 items-center justify-center rounded-full bg-(--paper-sunken) text-(--color-accent)">
          <Spinner className="size-5 animate-spin" />
        </div>
        <div className="text-xs font-semibold text-(--ink-primary)">解析账单中...</div>
      </div>
    );
  } else if (fileName) {
    dropZoneContent = (
      <div className="space-y-2">
        <div className="mx-auto flex size-9 items-center justify-center rounded-full bg-(--color-income-bg) text-(--color-income)">
          <Check className="stroke-2.2 size-5" />
        </div>
        {fileCount > 1 ? (
          <div className="text-xs font-bold text-(--ink-primary)">{displayFileLabel}</div>
        ) : (
          <div
            className="flex items-center justify-center gap-1"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="max-w-56 truncate text-xs font-bold text-(--ink-primary)">
              {displayFileLabel}
            </span>
            {onRemoveFile && selectedFiles.length === 1 && (
              <PaperIconButton
                type="button"
                icon={X}
                size="sm"
                variant="ghost"
                className="size-5 p-0 text-(--ink-tertiary) hover:text-(--ink-primary)"
                aria-label={`移除 ${selectedFiles[0].name}`}
                onClick={() => onRemoveFile(0)}
              />
            )}
          </div>
        )}
        {detectedSource && (
          <div className="flex justify-center">
            <PaperChip size="sm" variant="income">
              已识别：{SOURCE_LABEL_MAP[detectedSource]}
            </PaperChip>
          </div>
        )}
        <div className="flex items-center justify-center gap-2.5 font-mono text-[11px] text-(--ink-tertiary)">
          <span>{fileSizeStr}</span>
          <span>共 {rowCount} 行</span>
        </div>
        {selectedFiles.length > 1 && onRemoveFile && (
          <div
            className="flex flex-wrap justify-center gap-1.5 pt-0.5"
            onClick={(e) => e.stopPropagation()}
          >
            {selectedFiles.map((f, idx) => (
              <span
                key={`${f.name}-${idx}`}
                className="inline-flex max-w-full items-center gap-1 rounded-(--badge-radius) border border-(--rule-hairline) bg-(--paper-sunken) px-2 py-0.5 font-mono text-[10px] text-(--ink-secondary)"
              >
                <span className="max-w-44 truncate">{f.name}</span>
                <PaperIconButton
                  type="button"
                  icon={X}
                  size="sm"
                  variant="ghost"
                  className="size-4 p-0 text-(--ink-tertiary) hover:text-(--ink-primary)"
                  aria-label={`移除 ${f.name}`}
                  onClick={() => onRemoveFile(idx)}
                />
              </span>
            ))}
          </div>
        )}
        <PaperButton
          variant="income"
          size="xs"
          onClick={(e) => {
            e.stopPropagation();
            fileInputRef.current?.click();
          }}
        >
          更换文件
        </PaperButton>
      </div>
    );
  } else {
    dropZoneContent = (
      <div className="space-y-1.5">
        <div className="mx-auto flex size-9 items-center justify-center rounded-full bg-(--paper-sunken) text-(--ink-secondary)">
          <FileUp className="stroke-1.8 size-5" />
        </div>
        <div className="text-xs font-semibold text-(--ink-primary)">
          点击或拖拽选择 CSV / XLSX 账单文件
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div
        onClick={() => {
          if (!isParsing) fileInputRef.current?.click();
        }}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        className={cn(
          'cursor-pointer rounded-(--radius-md) border-2 border-dashed bg-(--paper-sheet) px-4 py-7 text-center transition-all',
          dropZoneBorderClass
        )}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          onChange={onFileChange}
          className="hidden"
        />
        {dropZoneContent}
      </div>

      <div className="space-y-1.5">
        <div className="px-0.5 font-mono text-[11px] text-(--ink-tertiary)">
          {fileName ? '账单来源（可手动切换）' : '支持来源'}
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          {IMPORT_PRESETS.map((preset) => {
            const isSelected = selectedPresetId === preset.id;
            const IconComp = PRESET_ICON_MAP[preset.id] || Sliders;
            return (
              <PaperButton
                key={preset.id}
                type="button"
                variant="ghost"
                size="flush"
                onClick={() => onSelectPreset(preset.id)}
                className={cn(
                  'flex h-auto flex-col items-start gap-1.5 rounded-(--radius-md) border p-3 text-left font-normal whitespace-normal transition-all',
                  isSelected
                    ? 'border-(--ink-primary) bg-(--paper-sheet) shadow-xs ring-1 ring-(--ink-primary)'
                    : 'border-(--rule-hairline) bg-(--paper-sheet) hover:border-(--ink-tertiary)'
                )}
              >
                <div className="flex w-full items-center gap-2">
                  <div
                    className={cn(
                      'flex size-6.5 shrink-0 items-center justify-center rounded-(--badge-radius)',
                      isSelected
                        ? 'bg-(--color-income-bg) text-(--color-income)'
                        : 'bg-(--paper-sunken) text-(--ink-secondary)'
                    )}
                  >
                    <IconComp className="stroke-1.8 size-3.5" />
                  </div>
                  <div className="min-w-0 flex-1 text-[13px] font-bold text-(--ink-primary)">
                    {preset.name}
                  </div>
                </div>
                <div className="text-[11px] leading-relaxed break-words text-(--ink-tertiary)">
                  {preset.shortDesc}
                </div>
              </PaperButton>
            );
          })}
        </div>
      </div>

      <div className="flex items-center justify-between pt-2">
        <PaperButton variant="secondary" size="sm" onClick={onCancel}>
          取消
        </PaperButton>
        <PaperButton
          variant="ink"
          size="sm"
          disabled={rowCount === 0 || isParsing}
          onClick={onNext}
        >
          <span>下一步：确认字段</span>
          <ArrowRight className="ml-1 size-3.5" />
        </PaperButton>
      </div>
    </div>
  );
};
