import React, { useState } from 'react';
import type { Account } from '../../types/account';
import { PaperModal } from '../ui/PaperModal';
import { PaperCard } from '../ui/PaperCard';
import { PaperButton } from '../ui/PaperButton';
import { AmountInput } from '../ui/AmountInput';
import { centsToYuan, yuanToCents } from '../../domain/finance/balanceCalculator';
import { useLedgerStore } from '../../stores/useLedgerStore';
import { toast } from '../../stores/useToastStore';
import { cn } from '../../utils/cn';
import { todayDate } from '../../utils/date';

export interface ReconcileModalProps {
  account: Account | null;
  isOpen: boolean;
  onClose: () => void;
}

export const ReconcileModal: React.FC<ReconcileModalProps> = ({
  account,
  isOpen,
  onClose,
}) => {
  const { reconcileAccount } = useLedgerStore();
  const [targetYuan, setTargetYuan] = useState('');
  const [loading, setLoading] = useState(false);

  if (!account) return null;

  const currentCents = account.balance;
  const targetCents = yuanToCents(targetYuan || '0');
  const diffCents = targetCents - currentCents;

  const handleConfirm = async () => {
    if (!targetYuan.trim()) {
      toast.error('请输入实际清点金额');
      return;
    }
    setLoading(true);
    try {
      const today = todayDate();
      await reconcileAccount({
        accountId: account.id,
        targetBalance: targetCents,
        date: today,
        note: `对账校准 (${account.name})`,
      });
      setTargetYuan('');
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '平账校准失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <PaperModal
      isOpen={isOpen}
      onClose={onClose}
      title={`平账校准 · ${account.name}`}
    >
      <div className="space-y-4 p-4">
        <div className="flex items-center justify-between rounded-(--radius-sm) bg-(--paper-sunken) px-3 py-2 text-xs">
          <span className="text-(--ink-tertiary)">当前余额:</span>
          <span className="font-bold text-(--ink-primary) tabular-nums">
            ¥ {centsToYuan(currentCents)}
          </span>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-(--ink-secondary)">
            实际清点金额
          </label>
          <AmountInput
            value={targetYuan}
            onChange={setTargetYuan}
            placeholder={centsToYuan(currentCents)}
            variant="surface"
            size="md"
            aria-label="实际清点金额"
          />
        </div>

        {targetYuan.trim() !== '' && (
          <PaperCard
            variant="default"
            padding="sm"
            className="flex items-center justify-between text-xs"
          >
            <span className="text-(--ink-tertiary)">平账差额联动:</span>
            <span
              className={cn(
                'font-bold tabular-nums',
                diffCents > 0 && 'text-(--color-income)',
                diffCents < 0 && 'text-(--color-expense)',
                diffCents === 0 && 'text-(--ink-secondary)'
              )}
            >
              {diffCents > 0 && `+ ¥ ${centsToYuan(diffCents)} (调增)`}
              {diffCents < 0 && `- ¥ ${centsToYuan(Math.abs(diffCents))} (调减)`}
              {diffCents === 0 && '无差异'}
            </span>
          </PaperCard>
        )}

        <div className="flex gap-2 pt-2">
          <PaperButton variant="ghost" fullWidth onClick={onClose}>
            取消
          </PaperButton>
          <PaperButton
            variant="ink"
            fullWidth
            loading={loading}
            disabled={!targetYuan.trim()}
            onClick={handleConfirm}
          >
            确认校准平账
          </PaperButton>
        </div>
      </div>
    </PaperModal>
  );
};

export default ReconcileModal;
