import React, { useState } from 'react';
import type { Category } from '../../types/category';
import { centsToYuan, yuanToCents } from '../../domain/finance/balanceCalculator';
import { PaperModal } from '../ui/PaperModal';
import { PaperButton } from '../ui/PaperButton';
import { AmountInput } from '../ui/AmountInput';
import { CategoryBadge } from '../ui/CategoryBadge';

export interface BudgetConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: Category[];
  monthlyBudgetCents: number | null;
  categoryBudgetsCents: Record<string, number>;
  onSave: (config: {
    monthlyBudgetCents: number | null;
    categoryBudgetsCents: Record<string, number>;
  }) => void;
}

function centsToInputValue(cents: number | null | undefined): string {
  if (!cents || cents <= 0) return '';
  return centsToYuan(cents).replace(/\.00$/, '');
}

const BudgetConfigForm: React.FC<Omit<BudgetConfigModalProps, 'isOpen'>> = ({
  onClose,
  categories,
  monthlyBudgetCents,
  categoryBudgetsCents,
  onSave,
}) => {
  const expenseCategories = categories.filter((c) => c.type === 'expense');
  const [totalInput, setTotalInput] = useState(() => centsToInputValue(monthlyBudgetCents));
  const [catInputs, setCatInputs] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const cat of expenseCategories) {
      const val = categoryBudgetsCents[cat.id];
      if (val && val > 0) {
        initial[cat.id] = centsToInputValue(val);
      }
    }
    return initial;
  });

  const handleSubmit = (e: React.SyntheticEvent) => {
    e.preventDefault();
    const parsedTotal = totalInput.trim() ? yuanToCents(totalInput) : 0;
    const nextMonthly = parsedTotal > 0 ? parsedTotal : null;

    const nextCategoryBudgets: Record<string, number> = {};
    for (const cat of expenseCategories) {
      const raw = (catInputs[cat.id] || '').trim();
      if (!raw) continue;
      const cents = yuanToCents(raw);
      if (cents > 0) {
        nextCategoryBudgets[cat.id] = cents;
      }
    }

    onSave({
      monthlyBudgetCents: nextMonthly,
      categoryBudgetsCents: nextCategoryBudgets,
    });
    onClose();
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 p-4">
      <div className="space-y-1.5">
        <label className="block font-mono text-[11px] font-medium text-(--ink-tertiary)">
          月度总预算
        </label>
        <AmountInput
          size="md"
          value={totalInput}
          onChange={setTotalInput}
          placeholder="不限"
        />
      </div>

      {expenseCategories.length > 0 && (
        <div className="space-y-2 border-t border-dashed border-(--rule-hairline) pt-3">
          <div className="font-mono text-[11px] font-medium text-(--ink-tertiary)">
            分类月预算
          </div>
          <div
            data-sheet-no-drag="true"
            className="max-h-[40vh] divide-y divide-dashed divide-(--rule-hairline)/60 overflow-y-auto pr-0.5"
          >
            {expenseCategories.map((cat) => (
              <div
                key={cat.id}
                className="flex items-center justify-between gap-3 py-2"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <CategoryBadge iconName={cat.icon} type="expense" size="sm" />
                  <span className="truncate text-xs font-medium text-(--ink-primary)">
                    {cat.name}
                  </span>
                </div>
                <div className="w-28 shrink-0">
                  <AmountInput
                    size="sm"
                    value={catInputs[cat.id] || ''}
                    onChange={(val) =>
                      setCatInputs((prev) => ({ ...prev, [cat.id]: val }))
                    }
                    placeholder="不限"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex items-center justify-end gap-2 border-t border-dashed border-(--rule-hairline) pt-3">
        <PaperButton type="button" variant="secondary" size="sm" onClick={onClose}>
          取消
        </PaperButton>
        <PaperButton type="submit" variant="primary" size="sm">
          保存
        </PaperButton>
      </div>
    </form>
  );
};

export const BudgetConfigModal: React.FC<BudgetConfigModalProps> = ({
  isOpen,
  onClose,
  categories,
  monthlyBudgetCents,
  categoryBudgetsCents,
  onSave,
}) => {
  return (
    <PaperModal isOpen={isOpen} onClose={onClose} title="月度预算">
      {isOpen && (
        <BudgetConfigForm
          onClose={onClose}
          categories={categories}
          monthlyBudgetCents={monthlyBudgetCents}
          categoryBudgetsCents={categoryBudgetsCents}
          onSave={onSave}
        />
      )}
    </PaperModal>
  );
};

export default BudgetConfigModal;
