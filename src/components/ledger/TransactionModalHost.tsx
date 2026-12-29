import React, { Suspense, lazy, useMemo, useRef } from 'react';
import { AddTransactionModal } from './AddTransactionModal';
import { useLedgerStore } from '../../stores/useLedgerStore';
import { useAccountStore } from '../../stores/useAccountStore';
import { usePreferenceStore } from '../../stores/usePreferenceStore';
import { useOverlayStore } from '../../stores/useOverlayStore';

const TransferModal = lazy(() =>
  import('../assets/TransferModal').then((m) => ({ default: m.TransferModal }))
);
const ReconcileModal = lazy(() =>
  import('../assets/ReconcileModal').then((m) => ({ default: m.ReconcileModal }))
);
const ReconcileRecordModal = lazy(() =>
  import('../assets/ReconcileRecordModal').then((m) => ({ default: m.ReconcileRecordModal }))
);
const BudgetConfigModal = lazy(() =>
  import('../stats/BudgetConfigModal').then((m) => ({ default: m.BudgetConfigModal }))
);

export interface TransactionModalHostProps {
  onTransactionCreated?: (txId: string, txDate?: string) => void;
}

export const TransactionModalHost: React.FC<TransactionModalHostProps> = ({
  onTransactionCreated,
}) => {
  const currentMonth = useLedgerStore((s) => s.currentMonth);
  const transactions = useLedgerStore((s) => s.transactions);
  const accounts = useAccountStore((s) => s.accounts);
  const monthlyBudgetCents = usePreferenceStore((s) => s.monthlyBudgetCents);
  const monthlyBudgetOverrides = usePreferenceStore((s) => s.monthlyBudgetOverrides);
  const saveBudgetConfig = usePreferenceStore((s) => s.saveBudgetConfig);
  const isAddTxOpen = useOverlayStore((s) => s.isAddTxOpen);
  const editingTxId = useOverlayStore((s) => s.editingTxId);
  const transferRequest = useOverlayStore((s) => s.transferRequest);
  const reconcileAccountId = useOverlayStore((s) => s.reconcileAccountId);
  const inspectingReconcileTxId = useOverlayStore((s) => s.inspectingReconcileTxId);
  const budgetModalTarget = useOverlayStore((s) => s.budgetModalTarget);
  const closeTransactionModal = useOverlayStore((s) => s.closeTransactionModal);
  const closeTransferModal = useOverlayStore((s) => s.closeTransferModal);
  const openReconcileModal = useOverlayStore((s) => s.openReconcileModal);
  const closeReconcileModal = useOverlayStore((s) => s.closeReconcileModal);
  const closeReconcileRecordModal = useOverlayStore((s) => s.closeReconcileRecordModal);
  const closeBudgetModal = useOverlayStore((s) => s.closeBudgetModal);
  const setFreshTxId = useOverlayStore((s) => s.setFreshTxId);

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

  const hasOpenedBudgetRef = useRef(false);
  const hasOpenedReconcileRef = useRef(false);
  const hasOpenedReconcileRecordRef = useRef(false);
  const hasOpenedTransferRef = useRef(false);

  if (budgetModalTarget) hasOpenedBudgetRef.current = true;
  if (reconcileAccount) hasOpenedReconcileRef.current = true;
  if (inspectingReconcileTx) hasOpenedReconcileRecordRef.current = true;
  if (transferRequest) hasOpenedTransferRef.current = true;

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

      {hasOpenedBudgetRef.current && (
        <Suspense fallback={null}>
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
        </Suspense>
      )}

      {hasOpenedReconcileRef.current && (
        <Suspense fallback={null}>
          <ReconcileModal
            account={reconcileAccount}
            isOpen={Boolean(reconcileAccount)}
            onClose={closeReconcileModal}
          />
        </Suspense>
      )}

      {hasOpenedReconcileRecordRef.current && (
        <Suspense fallback={null}>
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
        </Suspense>
      )}

      {hasOpenedTransferRef.current && (
        <Suspense fallback={null}>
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
        </Suspense>
      )}
    </>
  );
};
