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
  plannedExpenseCents?: number;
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
  plannedExpenseCents = 0,
  allowScopeToggle = true,
  onSave,
}) => {
  const overrideCents = monthlyBudgetOverrides[targetMonth];
  const hasOverride = allowScopeToggle && typeof overrideCents === 'number' && overrideCents > 0;
  const [scope, setScope] = useState<'default' | 'month'>(() => (hasOverride ? 'month' : 'default'));
  const [isDirty, setIsDirty] = useState(false);

  const {
    expr,
    setExpr,
    getLatestExpr,
    hasOperator,
    trailingOperator,
    evaluatedVal,
    handleDigit: rawHandleDigit,
    handleOperator: rawHandleOperator,
    handleBackspace: rawHandleBackspace,
    handleClear: rawHandleClear,
  } = useCalculatorInput(centsToInputValue(hasOverride ? overrideCents : monthlyBudgetCents));

  const handleDigit = (d: string) => {
    setIsDirty(true);
    rawHandleDigit(d);
  };

  const handleOperator = (op: Parameters<typeof rawHandleOperator>[0]) => {
    setIsDirty(true);
    rawHandleOperator(op);
  };

  const handleBackspace = () => {
    setIsDirty(true);
    rawHandleBackspace();
  };

  const handleClear = () => {
    setIsDirty(true);
    rawHandleClear();
  };

  const parsedAmountCents = yuanToCents(evaluatedVal);
  const committedExpenseCents = (currentExpenseCents ?? 0) + plannedExpenseCents;
  const hasExpensePreview = typeof currentExpenseCents === 'number' && parsedAmountCents > 0;
  const previewRemaining = hasExpensePreview ? parsedAmountCents - committedExpenseCents : 0;
  const isPreviewOver = hasExpensePreview && previewRemaining < 0;

  const handleScopeChange = (nextScope: string) => {
    const typedScope = nextScope as 'default' | 'month';
    setScope(typedScope);
    if (isDirty) return;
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

  let confirmLabel = '保存';
  if (parsedAmountCents === 0) {
    if (allowScopeToggle && scope === 'month' && hasOverride) {
      confirmLabel = '恢复默认';
    } else if ((!allowScopeToggle || scope === 'default') && monthlyBudgetCents && monthlyBudgetCents > 0) {
      confirmLabel = '清除预算';
    }
  }

  return (
    <div>
      <div className="space-y-3 px-4 pt-3 pb-2.5">
        {allowScopeToggle && (
          <div className="space-y-1.5">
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
              {scope === 'month' && hasOverride && (
                <PaperButton type="button" variant="ghost" size="xs" onClick={handleResetOverride}>
                  恢复默认
                </PaperButton>
              )}
            </div>
            {scope === 'month' && typeof monthlyBudgetCents === 'number' && monthlyBudgetCents > 0 && (
              <div className="font-mono text-[11px] text-(--ink-tertiary) tabular-nums">
                每月通用默认 ¥{centsToYuan(monthlyBudgetCents)}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-wrap gap-1.5">
          {PRESET_AMOUNTS_YUAN.map((preset) => (
            <PaperChip
              key={preset}
              selected={parsedAmountCents === preset * 100}
              onClick={() => {
                setIsDirty(true);
                setExpr(String(preset));
              }}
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
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 bg-(--paper-sunken)/50 px-4 py-2 font-mono text-[11px] tabular-nums">
          <div className="flex flex-wrap items-center gap-x-2.5 text-(--ink-tertiary)">
            <span>已支出 ¥{centsToYuan(currentExpenseCents)}</span>
            {plannedExpenseCents > 0 && (
              <span>待入账 ¥{centsToYuan(plannedExpenseCents)}</span>
            )}
          </div>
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
        confirmLabel={confirmLabel}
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
  plannedExpenseCents,
  allowScopeToggle = true,
  onSave,
}) => {
  const [openSeq, setOpenSeq] = useState(0);
  const [prevOpen, setPrevOpen] = useState(isOpen);
  if (isOpen !== prevOpen) {
    setPrevOpen(isOpen);
    if (isOpen) {
      setOpenSeq((n) => n + 1);
    }
  }

  return (
    <PaperModal isOpen={isOpen} onClose={onClose} title="月度预算">
      <BudgetConfigForm
        key={`${targetMonth}-${openSeq}`}
        onClose={onClose}
        targetMonth={targetMonth}
        monthlyBudgetCents={monthlyBudgetCents}
        monthlyBudgetOverrides={monthlyBudgetOverrides}
        currentExpenseCents={currentExpenseCents}
        plannedExpenseCents={plannedExpenseCents}
        allowScopeToggle={allowScopeToggle}
        onSave={onSave}
      />
    </PaperModal>
  );
};

export default BudgetConfigModal;
