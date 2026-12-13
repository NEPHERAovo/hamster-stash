import React, { useMemo } from 'react';
import { AddTransactionModal } from './AddTransactionModal';
import { TransferModal } from '../assets/TransferModal';
import { ReconcileModal } from '../assets/ReconcileModal';
import { ReconcileRecordModal } from '../assets/ReconcileRecordModal';
import { BudgetConfigModal } from '../stats/BudgetConfigModal';
import { useLedgerStore } from '../../stores/useLedgerStore';
import { useAccountStore } from '../../stores/useAccountStore';
import { usePreferenceStore } from '../../stores/usePreferenceStore';
import { useOverlayStore } from '../../stores/useOverlayStore';

export interface TransactionModalHostProps {
  onTransactionCreated?: (txId: string, txDate?: string) => void;
}

export const TransactionModalHost: React.FC<TransactionModalHostProps> = ({
  onTransactionCreated,
}) => {
  const { currentMonth, transactions } = useLedgerStore();
  const accounts = useAccountStore((s) => s.accounts);
  const { monthlyBudgetCents, monthlyBudgetOverrides, saveBudgetConfig } = usePreferenceStore();
  const {
    isAddTxOpen,
    editingTxId,
    transferRequest,
    reconcileAccountId,
    inspectingReconcileTxId,
    budgetModalTarget,
    closeTransactionModal,
    closeTransferModal,
    openReconcileModal,
    closeReconcileModal,
    closeReconcileRecordModal,
    closeBudgetModal,
    setFreshTxId,
  } = useOverlayStore();

  const editingTx = useMemo(
    () => (editingTxId ? transactions.find((t) => t.id === editingTxId) ?? null : null),
    [editingTxId, transactions]
  );

  const editingTransferTx = useMemo(
    () =>
      transferRequest?.txId
        ? transactions.find((t) => t.id === transferRequest.txId) ?? null
        : null,
    [transferRequest, transactions]
  );

  const reconcileAccount = useMemo(
    () => (reconcileAccountId ? accounts.find((a) => a.id === reconcileAccountId) ?? null : null),
    [reconcileAccountId, accounts]
  );

  const inspectingReconcileTx = useMemo(
    () =>
      inspectingReconcileTxId
        ? transactions.find((t) => t.id === inspectingReconcileTxId) ?? null
        : null,
    [inspectingReconcileTxId, transactions]
  );

  const inspectingReconcileAccount = useMemo(
    () =>
      inspectingReconcileTx
        ? accounts.find((a) => a.id === inspectingReconcileTx.accountId) ?? null
        : null,
    [inspectingReconcileTx, accounts]
  );

  return (
    <>
      <AddTransactionModal
        isOpen={isAddTxOpen || Boolean(editingTx)}
        editingTransaction={editingTx}
        onClose={closeTransactionModal}
        onSuccess={(newId, txDate) => {
          setFreshTxId(newId);
          if (!editingTx) {
            onTransactionCreated?.(newId, txDate);
          }
        }}
      />

      <BudgetConfigModal
        isOpen={Boolean(budgetModalTarget)}
        onClose={closeBudgetModal}
        targetMonth={budgetModalTarget?.month ?? currentMonth}
        monthlyBudgetCents={monthlyBudgetCents}
        monthlyBudgetOverrides={monthlyBudgetOverrides}
        currentExpenseCents={budgetModalTarget?.expenseCents ?? 0}
        plannedExpenseCents={budgetModalTarget?.plannedExpenseCents ?? 0}
        onSave={saveBudgetConfig}
      />

      <ReconcileModal
        account={reconcileAccount}
        isOpen={Boolean(reconcileAccount)}
        onClose={closeReconcileModal}
      />

      <ReconcileRecordModal
        transaction={inspectingReconcileTx}
        account={inspectingReconcileAccount}
        isOpen={Boolean(inspectingReconcileTx)}
        onClose={closeReconcileRecordModal}
        onDelete={async (txId) => {
          await useLedgerStore.getState().deleteTransaction(txId);
        }}
        onReconcileAgain={(acct) => openReconcileModal(acct.id)}
      />

      <TransferModal
        isOpen={Boolean(transferRequest)}
        editingTransaction={editingTransferTx}
        defaultFromAccountId={transferRequest?.defaultFromId}
        defaultToAccountId={transferRequest?.defaultToId}
        accounts={accounts}
        onClose={closeTransferModal}
        onConfirm={async (input) => {
          const payload = {
            type: 'transfer' as const,
            amount: input.amountCents,
            accountId: input.fromAccountId,
            toAccountId: input.toAccountId,
            date: input.date,
            note: input.note,
            categoryId: 'cat_transfer',
          };
          if (editingTransferTx) {
            await useLedgerStore.getState().updateTransaction(editingTransferTx.id, payload);
          } else {
            await useLedgerStore.getState().recordTransaction(payload);
          }
        }}
        onDelete={async (id) => {
          await useLedgerStore.getState().deleteTransaction(id);
        }}
      />
    </>
  );
};
