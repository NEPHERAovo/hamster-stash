import React from 'react';
import type { Transaction } from '../../types/transaction';
import type { Category } from '../../types/category';
import type { Account } from '../../types/account';
import { TransactionItem } from './TransactionItem';
import { centsToYuan } from '../../domain/finance/balanceCalculator';

export interface SkinTransactionGroupProps {
  visibleDates: string[];
  groups: Record<string, Transaction[]>;
  offsetMap: Map<string, number>;
  expenseNoteMap: Map<string, string>;
  catMap: Map<string, Category>;
  acctMap: Map<string, Account>;
  activeFreshId?: string | null;
  contained?: boolean;
  isSearching?: boolean;
  onSelectTransaction?: (tx: Transaction) => void;
}

export function computeDayFlowDisplay(
  txList: Transaction[],
  acctMap: Map<string, Account>,
  offsetMap: Map<string, number>
): { dayNet: number; hasPostedFlow: boolean; formatted: string } {
  let dayNet = 0;
  let hasPostedFlow = false;
  for (const t of txList) {
    if (t.isPlanned || acctMap.get(t.accountId)?.includeInNetWorth === false) continue;
    if (t.type === 'expense') {
      hasPostedFlow = true;
      dayNet -= Math.max(0, t.amount - (offsetMap.get(t.id) || 0));
    } else if (t.type === 'income' && !t.offsetTransactionId) {
      hasPostedFlow = true;
      dayNet += t.amount;
    }
  }
  let formatted = `¥${centsToYuan(0)}`;
  if (dayNet > 0) formatted = `+¥${centsToYuan(dayNet)}`;
  else if (dayNet < 0) formatted = `-¥${centsToYuan(Math.abs(dayNet))}`;
  return { dayNet, hasPostedFlow, formatted };
}

export function renderDayTransactionItems(
  txList: Transaction[],
  props: Pick<
    SkinTransactionGroupProps,
    'catMap' | 'acctMap' | 'offsetMap' | 'expenseNoteMap' | 'activeFreshId' | 'isSearching' | 'onSelectTransaction'
  >
): React.ReactNode {
  return txList.map((tx, idx) => (
    <TransactionItem
      key={tx.id}
      transaction={tx}
      category={props.catMap.get(tx.categoryId)}
      account={props.acctMap.get(tx.accountId)}
      toAccount={tx.toAccountId ? props.acctMap.get(tx.toAccountId) : undefined}
      isFresh={props.activeFreshId === tx.id}
      isLastInGroup={idx === txList.length - 1}
      showDate={props.isSearching}
      offsetAmount={props.offsetMap.get(tx.id)}
      offsetTargetNote={tx.offsetTransactionId ? props.expenseNoteMap.get(tx.offsetTransactionId) : undefined}
      onClick={() => props.onSelectTransaction?.(tx)}
    />
  ));
}
