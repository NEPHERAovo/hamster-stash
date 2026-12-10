import React, { useMemo } from 'react';
import { BookBookmarkIcon as NotebookText, ChartBarIcon as BarChart3, WalletIcon as Wallet, type Icon as PhosphorIcon } from '@phosphor-icons/react';
import { usePluginUIStore } from '../../core/plugin/SlotStore';
import { getCategoryIcon } from '../../utils/categoryIcons';
import { FloatingActionButton } from '../ui/FloatingActionButton';
import { IosHapticSwitchOverlay } from '../ui/IosHapticSwitchOverlay';
import { shouldUseIosSwitchOverlay, triggerHaptic } from '../../utils/haptics';
import { cn } from '../../utils/cn';

export interface PaperBottomNavProps {
  currentTab: string;
  onTabChange: (tab: string) => void;
  onAddClick?: () => void;
  showAddButton?: boolean;
  isAddOpen?: boolean;
  addButtonTitle?: string;
  hidden?: boolean;
  className?: string;
  tabs?: Array<{ id?: string; label?: string; order?: number }>;
}

export const PaperBottomNav: React.FC<PaperBottomNavProps> = ({
  currentTab,
  onTabChange,
  onAddClick,
  showAddButton = false,
  isAddOpen = false,
  addButtonTitle,
  hidden = false,
  className,
}) => {
  const pluginTabs = usePluginUIStore((s) => s.navTabs);
  const useIosOverlay = shouldUseIosSwitchOverlay();

  const getDefaultTitle = () => {
    if (isAddOpen) return '收起便签';
    const activePluginTab = pluginTabs.find((pt) => pt.id === currentTab);
    if (activePluginTab?.addAction?.title) return activePluginTab.addAction.title;
    if (currentTab === 'assets') return '新建账户';
    return '记账';
  };
  const resolvedAddTitle = addButtonTitle || getDefaultTitle();

  const allTabs = useMemo(() => {
    const builtinTabs = [
      { id: 'ledger', label: '账本', icon: NotebookText as PhosphorIcon, order: 10 },
      { id: 'stats', label: '统计', icon: BarChart3 as PhosphorIcon, order: 20 },
      { id: 'assets', label: '资产', icon: Wallet as PhosphorIcon, order: 40 },
    ];

    const mappedPluginTabs = pluginTabs.map((pt) => ({
      id: pt.id,
      label: pt.label,
      icon: (typeof pt.icon === 'string' ? getCategoryIcon(pt.icon) : pt.icon) as React.ComponentType<{ size?: number; className?: string }>,
      order: pt.order ?? 30,
    }));

    return [...builtinTabs, ...mappedPluginTabs].sort((a, b) => a.order - b.order);
  }, [pluginTabs]);

  if (hidden) return null;

  return (
    <>
      <div
        className="pointer-events-none fixed bottom-0 left-1/2 z-30 h-[calc(62px+var(--dock-bottom))] w-full max-w-[430px] -translate-x-1/2 border-t border-(--rule-hairline)/60 bg-gradient-to-t from-(--paper-base)/85 via-(--paper-base)/40 to-transparent backdrop-blur-[2px]"
        aria-hidden="true"
      />

      {showAddButton && onAddClick && (
        <FloatingActionButton
          onClick={onAddClick}
          title={resolvedAddTitle}
          rotated={isAddOpen}
          placement="dock"
        />
      )}

      <nav className={cn('pointer-events-none fixed bottom-0 left-1/2 z-50 w-full max-w-[430px] -translate-x-1/2 px-4 pb-(--dock-bottom) select-none', className)}>
        <div className="pointer-events-auto relative pt-[3px]">
          <div
            className="absolute inset-x-0 bottom-0 h-13 rounded-[5px] border border-(--rule-hairline) bg-(--paper-sunken) shadow-[0_2px_6px_rgba(0,0,0,0.04)] dark:shadow-[0_3px_10px_rgba(0,0,0,0.24)]"
            aria-hidden="true"
          />
          <div className="relative z-10 flex items-end gap-1 px-1 pb-1">
            {allTabs.map((tab, idx) => {
              const Icon = tab.icon;
              const isActive = currentTab === tab.id;
              const handleSelectTab = () => {
                if (!isActive) {
                  triggerHaptic('tap');
                }
                onTabChange(tab.id);
              };
              const tabButton = (
                <button
                  type="button"
                  onClick={handleSelectTab}
                  className={cn(
                    'relative flex h-[51px] min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-1 overflow-hidden rounded-t-[3.5px] rounded-b-[2px] border border-b-0 pt-[3px] transition-[background-color,border-color,box-shadow,color] duration-200 select-none',
                    isActive
                      ? 'z-10 border-(--rule-hairline) bg-(--paper-sheet) text-(--ink-solid) shadow-[0_-1px_3px_rgba(0,0,0,0.03),0_1px_2px_rgba(0,0,0,0.03)]'
                      : 'z-1 border-transparent bg-transparent text-(--ink-tertiary) hover:text-(--ink-secondary)'
                  )}
                >
                  <span
                    data-testid={isActive ? 'paper-nav-active-bar' : undefined}
                    className={cn(
                      'pointer-events-none absolute inset-x-0 top-0 h-[3px] bg-(--color-accent) transition-opacity duration-200 ease-out',
                      isActive ? 'opacity-100' : 'opacity-0'
                    )}
                    aria-hidden="true"
                  />
                  <Icon
                    size={17}
                    className="shrink-0"
                  />
                  <span className="truncate px-0.5 font-sans text-[10px] leading-none font-semibold">
                    {tab.label}
                  </span>
                </button>
              );
              return (
                <React.Fragment key={tab.id}>
                  {idx > 0 && (
                    <div
                      className="pointer-events-none mb-0.5 h-4.5 w-0 shrink-0 self-center border-r border-dashed border-(--rule-hairline)/80"
                      aria-hidden="true"
                    />
                  )}
                  {useIosOverlay ? (
                    <div className="relative flex min-w-0 flex-1">
                      {tabButton}
                      <IosHapticSwitchOverlay disabled={isActive} onTrigger={handleSelectTab} />
                    </div>
                  ) : (
                    tabButton
                  )}
                </React.Fragment>
              );
            })}
          </div>
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-[5px] rounded-b-[5px] border-t border-(--rule-hairline)/90 bg-(--paper-sunken)"
            aria-hidden="true"
          />
        </div>
      </nav>
    </>
  );
};

export default PaperBottomNav;
