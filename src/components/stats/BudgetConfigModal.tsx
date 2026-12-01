import React, { useState } from 'react';
import { centsToYuan, yuanToCents } from '../../domain/finance/balanceCalculator';
import type { SaveBudgetConfigInput } from '../../stores/usePreferenceStore';
import { PaperModal } from '../ui/PaperModal';
import { PaperButton } from '../ui/PaperButton';
import { AmountInput } from '../ui/AmountInput';
import { SegToggle } from '../ui/SegToggle';

export interface BudgetConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetMonth: string;
  monthlyBudgetCents: number | null;
  monthlyBudgetOverrides: Record<string, number>;
  onSave: (config: SaveBudgetConfigInput) => void;
}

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
  onSave,
}) => {
  const overrideCents = monthlyBudgetOverrides[targetMonth];
  const hasOverride = typeof overrideCents === 'number' && overrideCents > 0;
  const [scope, setScope] = useState<'default' | 'month'>(() => (hasOverride ? 'month' : 'default'));
  const [amountInput, setAmountInput] = useState(() =>
    centsToInputValue(hasOverride ? overrideCents : monthlyBudgetCents)
  );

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
    const parsed = amountInput.trim() ? yuanToCents(amountInput) : 0;
    onSave({
      scope,
      month: targetMonth,
      amountCents: parsed > 0 ? parsed : null,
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

      <div className="space-y-1.5">
        <label className="block font-mono text-[11px] font-medium text-(--ink-tertiary)">
          {scope === 'month' ? `${formatMonthLabel(targetMonth)}预算` : '月度默认预算'}
        </label>
        <AmountInput
          size="md"
          value={amountInput}
          onChange={setAmountInput}
          placeholder="不限"
        />
      </div>

      <div className="flex items-center justify-between gap-2 border-t border-dashed border-(--rule-hairline) pt-3">
        <div>
          {hasOverride && (
            <PaperButton type="button" variant="ghost" size="sm" onClick={handleResetOverride}>
              恢复默认
            </PaperButton>
          )}
        </div>
        <div className="flex items-center gap-2">
          <PaperButton type="button" variant="secondary" size="sm" onClick={onClose}>
            取消
          </PaperButton>
          <PaperButton type="submit" variant="primary" size="sm">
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
          onSave={onSave}
        />
      )}
    </PaperModal>
  );
};

export default BudgetConfigModal;
