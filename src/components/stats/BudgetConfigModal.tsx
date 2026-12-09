import React, { useState } from 'react';
import { centsToYuan, yuanToCents } from '../../domain/finance/balanceCalculator';
import type { SaveBudgetConfigInput } from '../../stores/usePreferenceStore';
import { cn } from '../../utils/cn';
import { evaluateArithmetic } from '../../utils/math';
import { PaperModal } from '../ui/PaperModal';
import { PaperButton } from '../ui/PaperButton';
import { PaperChip } from '../ui/PaperChip';
import { SegToggle } from '../ui/SegToggle';
import { CalculatorAmountDisplay } from '../ui/CalculatorAmountDisplay';
import { TransactionKeypad } from '../ledger/TransactionKeypad';
import { useCalculatorInput, triggerHaptic } from '../ledger/useCalculatorInput';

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
  if (!cents || cents <= 0) return '0';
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

  const {
    expr,
    setExpr,
    getLatestExpr,
    hasOperator,
    trailingOperator,
    evaluatedVal,
    handleDigit,
    handleOperator,
    handleBackspace,
    handleClear,
  } = useCalculatorInput(centsToInputValue(hasOverride ? overrideCents : monthlyBudgetCents));

  const parsedAmountCents = yuanToCents(evaluatedVal);
  const hasExpensePreview = typeof currentExpenseCents === 'number' && parsedAmountCents > 0;
  const previewRemaining = hasExpensePreview ? parsedAmountCents - currentExpenseCents : 0;
  const isPreviewOver = hasExpensePreview && previewRemaining < 0;

  const handleScopeChange = (nextScope: string) => {
    const typedScope = nextScope as 'default' | 'month';
    setScope(typedScope);
    if (typedScope === 'default') {
      setExpr(centsToInputValue(monthlyBudgetCents));
    } else {
      setExpr(centsToInputValue(hasOverride ? overrideCents : monthlyBudgetCents));
    }
  };

  const handleSave = () => {
    triggerHaptic('confirm');
    const latestCents = yuanToCents(evaluateArithmetic(getLatestExpr()));
    onSave({
      scope: allowScopeToggle ? scope : 'default',
      month: targetMonth,
      amountCents: latestCents > 0 ? latestCents : null,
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

  const amountLabel =
    allowScopeToggle && scope === 'month' ? `${formatMonthLabel(targetMonth)}预算` : '月度默认预算';

  return (
    <div>
      <div className="space-y-3 px-4 pt-3 pb-2.5">
        {allowScopeToggle && (
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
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
            </div>
            {hasOverride && (
              <PaperButton type="button" variant="ghost" size="xs" onClick={handleResetOverride}>
                恢复默认
              </PaperButton>
            )}
          </div>
        )}

        <div className="flex flex-wrap gap-1.5">
          {PRESET_AMOUNTS_YUAN.map((preset) => (
            <PaperChip
              key={preset}
              selected={parsedAmountCents === preset * 100}
              onClick={() => setExpr(String(preset))}
            >
              ¥{preset}
            </PaperChip>
          ))}
        </div>
      </div>

      <CalculatorAmountDisplay
        expr={expr}
        hasOperator={hasOperator}
        evaluatedVal={evaluatedVal}
        label={amountLabel}
      />

      {hasExpensePreview && (
        <div className="flex items-center justify-between bg-(--paper-sunken)/50 px-4 py-2 font-mono text-[11px] tabular-nums">
          <span className="text-(--ink-tertiary)">已支出 ¥{centsToYuan(currentExpenseCents)}</span>
          <span
            className={cn(
              'font-semibold',
              isPreviewOver ? 'text-(--color-expense)' : 'text-(--color-income)'
            )}
          >
            {isPreviewOver
              ? `预计超支 ¥${centsToYuan(Math.abs(previewRemaining))}`
              : `预计剩余 ¥${centsToYuan(previewRemaining)}`}
          </span>
        </div>
      )}

      <TransactionKeypad
        onDigit={handleDigit}
        onOperator={handleOperator}
        onBackspace={handleBackspace}
        onClear={handleClear}
        onSubmit={() => handleSave()}
        hasOperator={hasOperator}
        trailingOperator={trailingOperator}
        isEditing={true}
        confirmLabel="保存"
        showContinueButton={false}
        includeSafeBottom={false}
      />
    </div>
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
