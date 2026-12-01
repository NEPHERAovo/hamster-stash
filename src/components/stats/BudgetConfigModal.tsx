import React, { useState } from 'react';
import { centsToYuan, yuanToCents } from '../../domain/finance/balanceCalculator';
import type { SaveBudgetConfigInput } from '../../stores/usePreferenceStore';
import { cn } from '../../utils/cn';
import { PaperModal } from '../ui/PaperModal';
import { PaperButton } from '../ui/PaperButton';
import { PaperChip } from '../ui/PaperChip';
import { AmountInput } from '../ui/AmountInput';
import { SegToggle } from '../ui/SegToggle';

export interface BudgetConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetMonth: string;
  monthlyBudgetCents: number | null;
  monthlyBudgetOverrides: Record<string, number>;
  currentExpenseCents?: number;
  allowScopeToggle?: boolean;
  onSave: (config: SaveBudgetConfigInput) => void;
}

const PRESET_AMOUNTS_YUAN = [1000, 2000, 3000, 5000, 8000];

function centsToInputValue(cents: number | null | undefined): string {
  if (!cents || cents <= 0) return '';
  return centsToYuan(cents).replace(/\.00$/, '');
}

function formatMonthLabel(ym: string): string {
  const [y, m] = ym.split('-');
  if (!y || !m) return ym;
  return `${y}年${Number(m)}月`;
}

const BudgetConfigForm: React.FC<Omit<BudgetConfigModalProps, 'isOpen'>> = ({
  onClose,
  targetMonth,
  monthlyBudgetCents,
  monthlyBudgetOverrides,
  currentExpenseCents,
  allowScopeToggle = true,
  onSave,
}) => {
  const overrideCents = monthlyBudgetOverrides[targetMonth];
  const hasOverride = allowScopeToggle && typeof overrideCents === 'number' && overrideCents > 0;
  const [scope, setScope] = useState<'default' | 'month'>(() => (hasOverride ? 'month' : 'default'));
  const [amountInput, setAmountInput] = useState(() =>
    centsToInputValue(hasOverride ? overrideCents : monthlyBudgetCents)
  );

  const parsedAmountCents = amountInput.trim() ? yuanToCents(amountInput) : 0;
  const hasExpensePreview = typeof currentExpenseCents === 'number' && parsedAmountCents > 0;
  const previewRemaining = hasExpensePreview ? parsedAmountCents - currentExpenseCents : 0;
  const isPreviewOver = hasExpensePreview && previewRemaining < 0;

  const handleScopeChange = (nextScope: string) => {
    const typedScope = nextScope as 'default' | 'month';
    setScope(typedScope);
    if (typedScope === 'default') {
      setAmountInput(centsToInputValue(monthlyBudgetCents));
    } else {
      setAmountInput(centsToInputValue(hasOverride ? overrideCents : monthlyBudgetCents));
    }
  };

  const handleSubmit = (e: React.SyntheticEvent) => {
    e.preventDefault();
    onSave({
      scope: allowScopeToggle ? scope : 'default',
      month: targetMonth,
      amountCents: parsedAmountCents > 0 ? parsedAmountCents : null,
    });
    onClose();
  };

  const handleResetOverride = () => {
    onSave({
      scope: 'month',
      month: targetMonth,
      amountCents: null,
    });
    onClose();
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 p-4">
      <div className="flex flex-wrap gap-2">
        {PRESET_AMOUNTS_YUAN.map((preset) => (
          <PaperChip
            key={preset}
            selected={parsedAmountCents === preset * 100}
            onClick={() => setAmountInput(String(preset))}
          >
            ¥{preset}
          </PaperChip>
        ))}
      </div>

      <div className="space-y-1.5">
        <label className="block font-mono text-[11px] font-medium text-(--ink-tertiary)">
          {allowScopeToggle && scope === 'month'
            ? `${formatMonthLabel(targetMonth)}预算`
            : '月度默认预算'}
        </label>
        <AmountInput
          size="md"
          value={amountInput}
          onChange={setAmountInput}
          placeholder="输入金额或留空关闭"
        />
        {hasExpensePreview && (
          <div className="flex items-center justify-between pt-1 font-mono text-[11px] tabular-nums">
            <span className="text-(--ink-tertiary)">
              已支出 ¥{centsToYuan(currentExpenseCents)}
            </span>
            <span className={cn('font-semibold', isPreviewOver ? 'text-(--color-expense)' : 'text-(--color-income)')}>
              {isPreviewOver
                ? `预计超支 ¥${centsToYuan(Math.abs(previewRemaining))}`
                : `预计剩余 ¥${centsToYuan(previewRemaining)}`}
            </span>
          </div>
        )}
      </div>

      {allowScopeToggle && (
        <SegToggle
          options={[
            { value: 'default', label: '每月通用' },
            { value: 'month', label: `仅 ${formatMonthLabel(targetMonth)}` },
          ]}
          value={scope}
          onChange={handleScopeChange}
          size="sm"
          fullWidth
        />
      )}

      <div className="flex items-center justify-between gap-2 border-t border-dashed border-(--rule-hairline) pt-3">
        <div>
          {hasOverride && (
            <PaperButton type="button" variant="ghost" size="sm" onClick={handleResetOverride}>
              恢复默认
            </PaperButton>
          )}
        </div>
        <div className="flex flex-1 items-center justify-end gap-2">
          <PaperButton type="button" variant="sunken" size="sm" className="min-w-18" onClick={onClose}>
            取消
          </PaperButton>
          <PaperButton type="submit" variant="primary" size="sm" className="min-w-18">
            保存
          </PaperButton>
        </div>
      </div>
    </form>
  );
};

export const BudgetConfigModal: React.FC<BudgetConfigModalProps> = ({
  isOpen,
  onClose,
  targetMonth,
  monthlyBudgetCents,
  monthlyBudgetOverrides,
  currentExpenseCents,
  allowScopeToggle = true,
  onSave,
}) => {
  return (
    <PaperModal isOpen={isOpen} onClose={onClose} title="月度预算">
      {isOpen && (
        <BudgetConfigForm
          onClose={onClose}
          targetMonth={targetMonth}
          monthlyBudgetCents={monthlyBudgetCents}
          monthlyBudgetOverrides={monthlyBudgetOverrides}
          currentExpenseCents={currentExpenseCents}
          allowScopeToggle={allowScopeToggle}
          onSave={onSave}
        />
      )}
    </PaperModal>
  );
};

export default BudgetConfigModal;
