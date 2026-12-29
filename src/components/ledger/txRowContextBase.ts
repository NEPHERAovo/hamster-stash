import { createContext, useContext } from 'react';
import type { OverrideDescriptor, SlotDescriptor } from '../../core/plugin/types';
import type { VoucherAttachment } from '../../types/transaction';

export interface TxRowContextValue {
  itemOverride: OverrideDescriptor | null;
  badgeSlots: SlotDescriptor[];
  onPreviewVoucher: (voucher: VoucherAttachment) => void;
}

export const TxRowContext = createContext<TxRowContextValue | null>(null);

export function useTxRowContext(): TxRowContextValue | null {
  return useContext(TxRowContext);
}
