import React from 'react';
import { evaluateArithmetic } from '../../utils/math';
import { yuanToCents, centsToYuan } from '../../domain/finance/balanceCalculator';
import { PaperButton } from '../ui/PaperButton';
import { PaperChip } from '../ui/PaperChip';
import { PaperInput } from '../ui/PaperInput';
import { cn } from '../../utils/cn';

export interface AmortizeTrayPanelProps {
  expr: string;
  amortizeMonths: number | null;
  isCustomAmortize: boolean;
  customAmortizeInput: string;
  onSelectMonths: (months: number | null) => void;
  onCustomAmortizeToggle: (active: boolean, initialVal: string) => void;
  onCustomAmortizeChange: (val: string) => void;
  onConfirmCustom?: () => void;
}

const AMORTIZE_PRESETS = [
  { label: '不分期', months: null },
  { label: '3期', months: 3 },
  { label: '6期', months: 6 },
  { label: '12期', months: 12 },
  { label: '24期', months: 24 },
  { label: '36期', months: 36 },
];

export const AmortizeTrayPanel: React.FC<AmortizeTrayPanelProps> = ({
  expr,
  amortizeMonths,
  isCustomAmortize,
  customAmortizeInput,
  onSelectMonths,
  onCustomAmortizeToggle,
  onCustomAmortizeChange,
  onConfirmCustom,
}) => {
  const evaluatedCents = yuanToCents(evaluateArithmetic(expr));
  const parsedCustom = parseInt(customAmortizeInput, 10);
  const isCustomInvalid =
    isCustomAmortize &&
    customAmortizeInput.length > 0 &&
    (!Number.isFinite(parsedCustom) || parsedCustom < 2 || parsedCustom > 120);

  return (
    <div className="picker-fade-enter space-y-1.5 border-t border-dashed border-(--rule-hairline)/60 pt-2 pb-1 font-mono text-xs select-none">
      <div className="flex flex-wrap items-center gap-1.5">
        {AMORTIZE_PRESETS.map((opt) => (
          <PaperChip
            key={opt.label}
            selected={amortizeMonths === opt.months && !isCustomAmortize}
            onClick={() => onSelectMonths(opt.months)}
          >
            {opt.label}
          </PaperChip>
        ))}

        {isCustomAmortize ? (
          <div className="flex items-center gap-1">
            <div className="w-20">
              <PaperInput
                type="number"
                inputMode="numeric"
                min={2}
                max={120}
                autoFocus
                size="sm"
                value={customAmortizeInput}
                onChange={(e) => onCustomAmortizeChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !isCustomInvalid && amortizeMonths) {
                    onConfirmCustom?.();
                  }
                }}
                placeholder="期数"
                className={cn(isCustomInvalid && 'border-(--color-expense) focus-within:border-(--color-expense)')}
                rightIcon={<span className="text-[11px] text-(--ink-tertiary)">期</span>}
              />
            </div>
            {onConfirmCustom && (
              <PaperButton
                size="xs"
                variant="primary"
                disabled={isCustomInvalid || !amortizeMonths}
                onClick={onConfirmCustom}
              >
                确定
              </PaperButton>
            )}
          </div>
        ) : (
          <PaperChip
            selected={amortizeMonths !== null && ![3, 6, 12, 24, 36].includes(amortizeMonths)}
            onClick={() => {
              const initVal =
                amortizeMonths && ![3, 6, 12, 24, 36].includes(amortizeMonths)
                  ? String(amortizeMonths)
                  : '';
              onCustomAmortizeToggle(true, initVal);
            }}
          >
            {amortizeMonths && ![3, 6, 12, 24, 36].includes(amortizeMonths)
              ? `${amortizeMonths}期`
              : '自定义'}
          </PaperChip>
        )}
      </div>

      {isCustomInvalid ? (
        <div className="px-0.5 text-right font-mono text-[11px] text-(--color-expense)">
          请输入 2–120 期
        </div>
      ) : (
        amortizeMonths && evaluatedCents > 0 && (
          <div className="px-0.5 text-right font-mono text-[11px] text-(--ink-tertiary)">
            <span>
              约 ¥{centsToYuan(Math.floor(evaluatedCents / amortizeMonths))} / 月
            </span>
          </div>
        )
      )}
    </div>
  );
};

export default AmortizeTrayPanel;
