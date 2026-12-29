import type { NavTabDescriptor } from '../../core/plugin/types';

export interface BottomNavTabItem {
  id?: string;
  path?: string;
  label?: string;
  title?: string;
  name?: string;
  icon?: string;
  order?: number;
}

export interface OrderedNavTabEntry {
  id: string;
  label: string;
  icon?: NavTabDescriptor['icon'];
  order: number;
}

const BUILTIN_NAV_TABS: ReadonlyArray<OrderedNavTabEntry> = [
  { id: 'ledger', label: '账本', order: 10 },
  { id: 'stats', label: '统计', order: 20 },
  { id: 'assets', label: '资产', order: 40 },
];

export function buildOrderedNavTabs(pluginTabs: NavTabDescriptor[]): OrderedNavTabEntry[] {
  const mappedPluginTabs: OrderedNavTabEntry[] = pluginTabs.map((pt) => ({
    id: pt.id,
    label: pt.label,
    icon: pt.icon,
    order: pt.order ?? 30,
  }));
  return [...BUILTIN_NAV_TABS, ...mappedPluginTabs].sort((a, b) => a.order - b.order);
}

export function resolveBottomNavAddTitle(
  currentTab: string,
  isAddOpen: boolean,
  pluginTabs: NavTabDescriptor[],
  overrideTitle?: string
): string {
  if (overrideTitle) return overrideTitle;
  if (isAddOpen) return '收起便签';
  const activePluginTab = pluginTabs.find((pt) => pt.id === currentTab);
  if (activePluginTab?.addAction?.title) return activePluginTab.addAction.title;
  return currentTab === 'assets' ? '新建账户' : '记账';
}
