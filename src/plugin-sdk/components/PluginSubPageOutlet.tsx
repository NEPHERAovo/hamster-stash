import React, { useState } from 'react';
import { usePluginUIStore } from '../../core/plugin/SlotStore';
import { SubPageShell } from '../../components/layout/SubPageShell';

export const PluginSubPageOutlet: React.FC = () => {
  const activeSubPage = usePluginUIStore((s) => s.activeSubPage);
  const closeSubPage = usePluginUIStore((s) => s.closeSubPage);
  const [cachedSubPage, setCachedSubPage] = useState(activeSubPage);

  if (activeSubPage && activeSubPage !== cachedSubPage) {
    setCachedSubPage(activeSubPage);
  }

  const displaySubPage = activeSubPage ?? cachedSubPage;

  return (
    <SubPageShell
      isOpen={Boolean(activeSubPage)}
      onClose={closeSubPage}
      header={null}
    >
      {displaySubPage && (
        <displaySubPage.component onClose={closeSubPage} params={displaySubPage.params} />
      )}
    </SubPageShell>
  );
};
