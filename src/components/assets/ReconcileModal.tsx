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
  const reconcileAccount = useLedgerStore((s) => s.reconcileAccount);
  const isCredit = isCreditAccount(account);
  const currentCents = account.balance;
  const showSignToggle = isCredit || currentCents < 0;
  const [creditSign, setCreditSign] = useState<'debt' | 'surplus'>(() => {
    if (isCredit) return currentCents <= 0 ? 'debt' : 'surplus';
    return currentCents < 0 ? 'debt' : 'surplus';
  });
  const [isPristine, setIsPristine] = useState(currentCents !== 0);
  const [loading, setLoading] = useState(false);

  const initialExpr = currentCents === 0 ? '0' : centsToYuan(Math.abs(currentCents));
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
  } = useCalculatorInput(initialExpr);

  const handleDigit = (digit: string) => {
    if (isPristine) {
      setIsPristine(false);
      setExpr(digit === '.' ? '0.' : digit);
      return;
    }
    rawHandleDigit(digit);
  };

  const handleOperator = (op: '+' | '-' | '×' | '÷' | 'add-mul' | 'sub-div') => {
    setIsPristine(false);
    rawHandleOperator(op);
  };

  const handleBackspace = () => {
    setIsPristine(false);
    rawHandleBackspace();
  };

  const handleClear = () => {
    setIsPristine(false);
    rawHandleClear();
  };

  const isDebtMode = showSignToggle && creditSign === 'debt';
  const rawCents = yuanToCents(evaluatedVal);
  const targetCents = isDebtMode && rawCents > 0 ? -rawCents : rawCents;
  const diffCents = targetCents - currentCents;

  const handleConfirm = async () => {
    if (loading || diffCents === 0) return;
    triggerHaptic('confirm');
    const latestRawCents = yuanToCents(evaluateArithmetic(getLatestExpr()));
    const latestTargetCents = isDebtMode && latestRawCents > 0 ? -latestRawCents : latestRawCents;
    if (latestTargetCents === currentCents) return;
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

  const isCreditDebtContext = isCredit && isDebtMode && currentCents <= 0;
  let diffDisplayText = '无差异';
  if (diffCents > 0) {
    diffDisplayText = isCreditDebtContext
      ? `欠款减少 ¥ ${centsToYuan(diffCents)}`
      : `+ ¥ ${centsToYuan(diffCents)} (调增)`;
  } else if (diffCents < 0) {
    diffDisplayText = isCreditDebtContext
      ? `欠款增加 ¥ ${centsToYuan(Math.abs(diffCents))}`
      : `- ¥ ${centsToYuan(Math.abs(diffCents))} (调减)`;
  }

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

        {showSignToggle && (
          <SegToggle
            options={[
              { value: 'debt', label: isCredit ? '欠款' : '负额' },
              { value: 'surplus', label: isCredit ? '余款' : '正额' },
            ]}
            value={creditSign}
            onChange={(val) => {
              setCreditSign(val as 'debt' | 'surplus');
              setIsPristine(true);
            }}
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
        symbol={isDebtMode ? '-¥' : '¥'}
        symbolClassName={
          isDebtMode ? 'text-(--color-expense)' : 'text-(--ink-tertiary)'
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
          {diffDisplayText}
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
        isSubmitting={loading || diffCents === 0}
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
  const [cachedAccount, setCachedAccount] = useState<Account | null>(account);
  const [openSeq, setOpenSeq] = useState(0);
  const [prevOpen, setPrevOpen] = useState(isOpen);

  if (account && account !== cachedAccount) {
    setCachedAccount(account);
  }
  if (isOpen !== prevOpen) {
    setPrevOpen(isOpen);
    if (isOpen) {
      setOpenSeq((n) => n + 1);
    }
  }

  const displayAccount = account ?? cachedAccount;
  if (!displayAccount) return null;

  return (
    <PaperModal
      isOpen={isOpen}
      onClose={onClose}
      title={`平账校准 · ${displayAccount.name}`}
    >
      <ReconcileForm key={`${displayAccount.id}-${openSeq}`} account={displayAccount} onClose={onClose} />
    </PaperModal>
  );
};

export default ReconcileModal;
