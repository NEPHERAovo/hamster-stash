import React, { useState } from 'react';
import { cn } from '../../utils/cn';
import { AppShellPortalContext } from './SubPageContext';

export interface AppShellProps {
  children: React.ReactNode;
  className?: string;
  showGrid?: boolean;
}

export const AppShell: React.FC<AppShellProps> = ({
  children,
  className,
  showGrid = true,
}) => {
  const [shellEl, setShellEl] = useState<HTMLDivElement | null>(null);

  return (
    <div className="fixed inset-0 flex size-full flex-col items-center overflow-hidden bg-(--paper-base) text-(--ink-primary) select-none">
      <div className="paper-grain" aria-hidden="true" />

      {showGrid && <div className="grid-layer" aria-hidden="true" />}

      <div
        ref={setShellEl}
        className={cn(
          'relative mx-auto flex size-full min-h-0 max-w-[430px] flex-1 flex-col overflow-hidden bg-transparent shadow-[-1px_0_0_var(--rule-hairline),1px_0_0_var(--rule-hairline)]',
          className
        )}
      >
        <AppShellPortalContext.Provider value={shellEl}>
          {children}
        </AppShellPortalContext.Provider>
      </div>
    </div>
  );
};

export default AppShell;
