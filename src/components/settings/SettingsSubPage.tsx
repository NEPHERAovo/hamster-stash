import React, { useState } from 'react';
import { SettingsCard } from './SettingsCard';
import { CategoryManageSubPage } from './CategoryManageSubPage';
import { DataManageSubPage } from './DataManageSubPage';
import { ImportSubPage } from './ImportSubPage';
import { PageHeader, SubPageBackButton, SubPageShell } from '../layout';
import { reloadAllDomainStores } from '../../stores/appCoordinator';

export const SettingsSubPage: React.FC = () => {
  const [isCategoryManageOpen, setIsCategoryManageOpen] = useState(false);
  const [isDataManageOpen, setIsDataManageOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);

  return (
    <div className="w-full pb-8 select-none">
      <div className="px-4 pt-2">
        <SettingsCard
          onOpenImport={() => setIsImportOpen(true)}
          onOpenCategories={() => setIsCategoryManageOpen(true)}
          onOpenDataManage={() => setIsDataManageOpen(true)}
        />
      </div>

      <SubPageShell
        isOpen={isCategoryManageOpen}
        onClose={() => setIsCategoryManageOpen(false)}
        className="z-50"
        header={
          <PageHeader
            title="分类管理"
            centerTitle={true}
            leftAction={<SubPageBackButton label="设置" />}
          />
        }
      >
        <CategoryManageSubPage />
      </SubPageShell>

      <SubPageShell
        isOpen={isDataManageOpen}
        onClose={() => setIsDataManageOpen(false)}
        className="z-50"
        header={
          <PageHeader
            title="数据与备份"
            centerTitle={true}
            leftAction={<SubPageBackButton label="设置" />}
          />
        }
      >
        <DataManageSubPage onOpenImport={() => setIsImportOpen(true)} />
      </SubPageShell>

      <SubPageShell
        isOpen={isImportOpen}
        onClose={() => setIsImportOpen(false)}
        className="z-50"
        header={
          <PageHeader
            title="账本导入"
            centerTitle={true}
            leftAction={<SubPageBackButton label="返回" />}
          />
        }
      >
        <ImportSubPage
          onClose={() => setIsImportOpen(false)}
          onImportSuccess={() => {
            void reloadAllDomainStores({ includeSettings: false });
          }}
        />
      </SubPageShell>
    </div>
  );
};

export default SettingsSubPage;
