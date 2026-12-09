import React, { useState } from 'react';
import { isCreditAccount, type Account } from '../../types/account';
import { PaperModal } from '../ui/PaperModal';
import { SegToggle } from '../ui/SegToggle';
import { CalculatorAmountDisplay } from '../ui/CalculatorAmountDisplay';
import { TransactionKeypad } from '../ledger/TransactionKeypad';
import { useCalculatorInput, triggerHaptic } from '../ledger/useCalculatorInput';
import { centsToYuan, yuanToCents } from '../../domain/finance/balanceCalculator';
import { useLedgerStore } from '../../stores/useLedgerStore';
import { toast } from '../../stores/useToastStore';
import { cn } from '../../utils/cn';
import { evaluateArithmetic } from '../../utils/math';
import { todayDate } from '../../utils/date';

export interface ReconcileModalProps {
  account: Account | null;
  isOpen: boolean;
  onClose: () => void;
}

const ReconcileForm: React.FC<{
  account: Account;
  onClose: () => void;
}> = ({ account, onClose }) => {
  const { reconcileAccount } = useLedgerStore();
  const isCredit = isCreditAccount(account);
  const [creditSign, setCreditSign] = useState<'debt' | 'surplus'>(() =>
    account.balance <= 0 ? 'debt' : 'surplus'
  );
  const [loading, setLoading] = useState(false);

  const {
    expr,
    getLatestExpr,
    hasOperator,
    trailingOperator,
    evaluatedVal,
    handleDigit,
    handleOperator,
    handleBackspace,
    handleClear,
  } = useCalculatorInput('0');

  const currentCents = account.balance;
  const rawCents = yuanToCents(evaluatedVal);
  const targetCents = isCredit && creditSign === 'debt' && rawCents > 0 ? -rawCents : rawCents;
  const diffCents = targetCents - currentCents;

  const handleConfirm = async () => {
    if (loading) return;
    triggerHaptic('confirm');
    const latestRawCents = yuanToCents(evaluateArithmetic(getLatestExpr()));
    const latestTargetCents =
      isCredit && creditSign === 'debt' && latestRawCents > 0 ? -latestRawCents : latestRawCents;
    setLoading(true);
    try {
      await reconcileAccount({
        accountId: account.id,
        targetBalance: latestTargetCents,
        date: todayDate(),
        note: `对账校准 (${account.name})`,
      });
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '平账校准失败');
    } finally {
      setLoading(false);
    }
  };

  const formattedCurrentBalance =
    currentCents < 0
      ? `-¥ ${centsToYuan(Math.abs(currentCents))}`
      : `¥ ${centsToYuan(currentCents)}`;

  return (
    <div>
      <div className="space-y-2.5 px-4 pt-3 pb-2.5">
        <div className="flex items-center justify-between gap-2 rounded-(--radius-sm) bg-(--paper-sunken) px-3 py-2 font-mono text-xs">
          <span className="text-(--ink-tertiary)">
            {isCredit && currentCents < 0 ? '当前欠款' : '当前余额'}
          </span>
          <span
            className={cn(
              'font-bold tabular-nums',
              currentCents < 0 ? 'text-(--color-expense)' : 'text-(--ink-primary)'
            )}
          >
            {formattedCurrentBalance}
          </span>
        </div>

        {isCredit && (
          <SegToggle
            options={[
              { value: 'debt', label: '欠款' },
              { value: 'surplus', label: '余款' },
            ]}
            value={creditSign}
            onChange={(val) => setCreditSign(val as 'debt' | 'surplus')}
            size="xs"
            fullWidth
          />
        )}
      </div>

      <CalculatorAmountDisplay
        expr={expr}
        hasOperator={hasOperator}
        evaluatedVal={evaluatedVal}
        label="实际清点"
        symbol={isCredit && creditSign === 'debt' ? '-¥' : '¥'}
        symbolClassName={
          isCredit && creditSign === 'debt' ? 'text-(--color-expense)' : 'text-(--ink-tertiary)'
        }
      />

      <div className="flex items-center justify-between bg-(--paper-sunken)/50 px-4 py-2 font-mono text-xs">
        <span className="text-(--ink-tertiary)">平账差额</span>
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
      </div>

      <TransactionKeypad
        onDigit={handleDigit}
        onOperator={handleOperator}
        onBackspace={handleBackspace}
        onClear={handleClear}
        onSubmit={() => {
          void handleConfirm();
        }}
        hasOperator={hasOperator}
        trailingOperator={trailingOperator}
        isEditing={true}
        isSubmitting={loading}
        confirmLabel="确认平账"
        showContinueButton={false}
        includeSafeBottom={false}
      />
    </div>
  );
};

export const ReconcileModal: React.FC<ReconcileModalProps> = ({
  account,
  isOpen,
  onClose,
}) => {
  if (!account) return null;

  return (
    <PaperModal
      isOpen={isOpen}
      onClose={onClose}
      title={`平账校准 · ${account.name}`}
    >
      {isOpen && <ReconcileForm key={account.id} account={account} onClose={onClose} />}
    </PaperModal>
  );
};

export default ReconcileModal;
