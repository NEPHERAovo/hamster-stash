import type { NavTabDescriptor } from '../../core/plugin/types';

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
