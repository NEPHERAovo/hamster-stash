import React, { useMemo } from 'react';
import { usePluginUIStore } from '../../core/plugin/SlotStore';
import { LiquidGlassDock } from '../ui/liquid-glass/LiquidGlassDock';
import type { DockTabItem } from '../ui/liquid-glass/drawDockTexture';
import { FloatingActionButton } from '../ui/FloatingActionButton';
import { cn } from '../../utils/cn';
import {
  buildOrderedNavTabs,
  resolveBottomNavAddTitle,
  type BottomNavTabItem,
} from './bottomNavHelpers';

export interface ModernBottomNavProps {
  currentTab: string;
  onTabChange: (tab: string) => void;
  onAddClick?: () => void;
  showAddButton?: boolean;
  isAddOpen?: boolean;
  addButtonTitle?: string;
  hidden?: boolean;
  className?: string;
  tabs?: BottomNavTabItem[];
}

const resolveDockMaxWidthClass = (tabCount: number): string => {
  if (tabCount <= 2) return 'max-w-[200px]';
  if (tabCount === 3) return 'max-w-[276px]';
  if (tabCount === 4) return 'max-w-[366px]';
  return 'max-w-[398px]';
};

export const ModernBottomNav: React.FC<ModernBottomNavProps> = ({
  currentTab,
  onTabChange,
  onAddClick,
  showAddButton = false,
  isAddOpen = false,
  addButtonTitle,
  hidden = false,
  className,
  tabs,
}) => {
  const pluginTabs = usePluginUIStore((s) => s.navTabs);

  const resolvedAddTitle = resolveBottomNavAddTitle(currentTab, isAddOpen, pluginTabs, addButtonTitle);

  const allTabs: DockTabItem[] = useMemo(() => {
    if (tabs && tabs.length > 0) {
      return tabs;
    }

    return buildOrderedNavTabs(pluginTabs).map((t) => ({
      id: t.id,
      label: t.label,
      icon: typeof t.icon === 'string' ? t.icon : undefined,
      order: t.order,
    }));
  }, [pluginTabs, tabs]);

  return (
    <>
      {!hidden && showAddButton && onAddClick && (
        <FloatingActionButton
          onClick={onAddClick}
          title={resolvedAddTitle}
          rotated={isAddOpen}
          placement="dock"
        />
      )}

      <div
        aria-hidden={hidden || undefined}
        className={cn(
          'pointer-events-none fixed bottom-0 left-1/2 z-50 w-full max-w-[430px] -translate-x-1/2 px-4 pb-(--dock-bottom) select-none',
          hidden && 'hidden',
          className
        )}
      >
        <div
          className={cn(
            'pointer-events-auto mx-auto w-full',
            resolveDockMaxWidthClass(allTabs.length)
          )}
        >
          <LiquidGlassDock
            className="h-[58px]"
            tabs={allTabs}
            activeTab={currentTab}
            onTabChange={onTabChange}
          />
        </div>
      </div>
    </>
  );
};

export default ModernBottomNav;
