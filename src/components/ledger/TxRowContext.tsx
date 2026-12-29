import React, { useMemo } from 'react';
import { usePluginUIStore } from '../../core/plugin/SlotStore';
import type { SlotDescriptor } from '../../core/plugin/types';
import type { VoucherAttachment } from '../../types/transaction';
import { TxRowContext, type TxRowContextValue } from './txRowContextBase';

export interface TxRowPluginProviderProps {
  onPreviewVoucher: (voucher: VoucherAttachment) => void;
  children: React.ReactNode;
}

const EMPTY_SLOTS: SlotDescriptor[] = [];

export const TxRowPluginProvider: React.FC<TxRowPluginProviderProps> = ({
  onPreviewVoucher,
  children,
}) => {
  const rawOverride = usePluginUIStore((s) => s.overrides['tx.row.item']);
  const rawSlots = usePluginUIStore((s) => s.slots['tx.row.badges'] ?? EMPTY_SLOTS);
  const enabledPlugins = usePluginUIStore((s) => s.enabledPlugins);

  const value = useMemo<TxRowContextValue>(() => {
    const itemOverride =
      rawOverride && enabledPlugins[rawOverride.pluginId] !== false ? rawOverride : null;
    const badgeSlots = rawSlots.filter((slot) => enabledPlugins[slot.pluginId] !== false);
    return { itemOverride, badgeSlots, onPreviewVoucher };
  }, [rawOverride, rawSlots, enabledPlugins, onPreviewVoucher]);

  return <TxRowContext.Provider value={value}>{children}</TxRowContext.Provider>;
};
