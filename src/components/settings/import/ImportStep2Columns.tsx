import React, { useState } from 'react';
import {
  ArrowLeftIcon as ArrowLeft,
  ArrowRightIcon as ArrowRight,
  CaretDownIcon as ChevronDown,
} from '@phosphor-icons/react';
import { PaperButton } from '../../ui/PaperButton';
import { PaperSelect } from '../../ui/PaperSelect';
import { PaperSwitch } from '../../ui/PaperSwitch';
import { cn } from '../../../utils/cn';
import type { CsvColumnMapping } from '../../../domain/import-export/csvMapper';
import type { BillSource } from '../../../domain/import-export/billNormalizer';

export interface ImportStep2ColumnsProps {
  headers: string[];
  sampleRows?: string[][];
  mapping: CsvColumnMapping;
  onChangeMapping: (mapping: CsvColumnMapping) => void;
  isReimbursementEnabled: boolean;
  detectedSource?: BillSource | null;
  skipClosedAndFullRefunds?: boolean;
  onChangeSkipClosedAndFullRefunds?: (checked: boolean) => void;
  skipDuplicates?: boolean;
  onChangeSkipDuplicates?: (checked: boolean) => void;
  aggregateWealthEarningsMonthly?: boolean;
  onChangeAggregateWealthEarningsMonthly?: (checked: boolean) => void;
  onPrev: () => void;
  onNext: () => void;
}

function getColumnSample(
  headers: string[],
  sampleRows: string[][],
  colName: string | undefined
): string {
  if (!colName) return '';
  const colIdx = headers.indexOf(colName);
  if (colIdx < 0) return '';
  for (const row of sampleRows) {
    const val = row[colIdx]?.trim();
    if (val && val !== '/') return val;
  }
  return '';
}

export const ImportStep2Columns: React.FC<ImportStep2ColumnsProps> = ({
  headers,
  sampleRows = [],
  mapping,
  onChangeMapping,
  isReimbursementEnabled,
  detectedSource,
  skipClosedAndFullRefunds = true,
  onChangeSkipClosedAndFullRefunds,
  skipDuplicates = true,
  onChangeSkipDuplicates,
  aggregateWealthEarningsMonthly = true,
  onChangeAggregateWealthEarningsMonthly,
  onPrev,
  onNext,
}) => {
  const isKnownPreset =
    detectedSource === 'wechat' || detectedSource === 'alipay' || detectedSource === 'elephant';
  const [showOptionalFields, setShowOptionalFields] = useState(!isKnownPreset);

  const colOptions = [
    { label: '（未指定）', value: '' },
    ...headers.map((h) => ({ label: h, value: h })),
  ];

  const isBillPlatform = detectedSource === 'wechat' || detectedSource === 'alipay';

  const coreFields = [
    { key: 'dateCol', label: '日期时间列', required: true },
    { key: 'amountCol', label: '金额列', required: true },
    { key: 'typeCol', label: '收支类型列', required: false },
    { key: 'categoryCol', label: '分类名称列', required: false },
  ];

  const optionalFields = [
    { key: 'accountCol', label: '账户渠道列', required: false },
    { key: 'noteCol', label: '备注说明列', required: false },
    ...(isReimbursementEnabled
      ? [{ key: 'reimburseCol', label: '是否报销列', required: false }]
      : []),
  ];

  const renderFieldRow = (field: { key: string; label: string; required: boolean }) => {
    const mappedCol = (mapping as Record<string, string | undefined>)[field.key] || '';
    const sample = getColumnSample(headers, sampleRows, mappedCol);
    return (
      <div key={field.key} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1 font-semibold text-(--ink-primary)">
            {field.required && <span className="text-(--color-expense)">*</span>}
            <span>{field.label}</span>
          </div>
          {sample && (
            <div className="mt-0.5 truncate font-mono text-[10px] text-(--ink-tertiary)">
              示例：{sample}
            </div>
          )}
        </div>
        <PaperSelect
          value={mappedCol}
          onChange={(e) =>
            onChangeMapping({
              ...mapping,
              [field.key]: e.target.value || undefined,
            })
          }
          containerClassName="max-w-40 shrink-0"
          className="bg-(--paper-sunken)"
        >
          {colOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </PaperSelect>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="divide-y divide-(--rule-hairline) rounded-(--radius-md) border border-(--rule-hairline) bg-(--paper-sheet) text-xs shadow-xs">
        {coreFields.map(renderFieldRow)}
        {isKnownPreset ? (
          <div>
            <PaperButton
              type="button"
              variant="ghost"
              size="flush"
              fullWidth
              aria-expanded={showOptionalFields}
              onClick={() => setShowOptionalFields((prev) => !prev)}
              className="flex h-auto items-center justify-between px-3.5 py-2 font-mono text-[11px] font-medium text-(--ink-secondary) hover:bg-(--paper-hover)/50"
            >
              <span>更多字段列 ({optionalFields.length})</span>
              <ChevronDown
                className={cn(
                  'size-3.5 text-(--ink-tertiary) transition-transform duration-200',
                  showOptionalFields && 'rotate-180'
                )}
              />
            </PaperButton>
            {showOptionalFields && (
              <div className="divide-y divide-(--rule-hairline) border-t border-(--rule-hairline)">
                {optionalFields.map(renderFieldRow)}
              </div>
            )}
          </div>
        ) : (
          optionalFields.map(renderFieldRow)
        )}
      </div>

      {(isBillPlatform || onChangeSkipDuplicates) && (
        <div className="divide-y divide-(--rule-hairline) rounded-(--radius-md) border border-(--rule-hairline) bg-(--paper-sheet) text-xs shadow-xs">
          {isBillPlatform && onChangeSkipClosedAndFullRefunds && (
            <div className="flex items-center justify-between px-3.5 py-2.5">
              <span className="font-semibold text-(--ink-primary)">过滤已关闭与全额退款</span>
              <PaperSwitch
                checked={skipClosedAndFullRefunds}
                onChange={onChangeSkipClosedAndFullRefunds}
                aria-label="过滤已关闭与全额退款"
              />
            </div>
          )}
          {onChangeSkipDuplicates && (
            <div className="flex items-center justify-between px-3.5 py-2.5">
              <span className="font-semibold text-(--ink-primary)">跳过已导入的重复账单</span>
              <PaperSwitch
                checked={skipDuplicates}
                onChange={onChangeSkipDuplicates}
                aria-label="跳过已导入的重复账单"
              />
            </div>
          )}
          {isBillPlatform && onChangeAggregateWealthEarningsMonthly && (
            <div className="flex items-center justify-between px-3.5 py-2.5">
              <span className="font-semibold text-(--ink-primary)">理财日收益按月汇总入账</span>
              <PaperSwitch
                checked={aggregateWealthEarningsMonthly}
                onChange={onChangeAggregateWealthEarningsMonthly}
                aria-label="理财日收益按月汇总入账"
              />
            </div>
          )}
        </div>
      )}

      <div className="flex items-center justify-between pt-2">
        <PaperButton variant="secondary" size="sm" onClick={onPrev}>
          <ArrowLeft className="mr-1 size-3.5" />
          <span>上一步</span>
        </PaperButton>
        <PaperButton
          variant="ink"
          size="sm"
          disabled={!mapping.dateCol || !mapping.amountCol}
          onClick={onNext}
        >
          <span>下一步：分类匹配</span>
          <ArrowRight className="ml-1 size-3.5" />
        </PaperButton>
      </div>
    </div>
  );
};
