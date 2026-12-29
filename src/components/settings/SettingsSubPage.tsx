import React, { Suspense, lazy, useState } from 'react';
import { SettingsCard } from './SettingsCard';
import { PageHeader, SubPageBackButton, SubPageShell } from '../layout';
import { reloadAllDomainStores } from '../../stores/appCoordinator';

const CategoryManageSubPage = lazy(() => import('./CategoryManageSubPage'));
const DataManageSubPage = lazy(() => import('./DataManageSubPage'));
const ImportSubPage = lazy(() => import('./ImportSubPage'));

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
        <Suspense fallback={null}>
          <CategoryManageSubPage />
        </Suspense>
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
        <Suspense fallback={null}>
          <DataManageSubPage onOpenImport={() => setIsImportOpen(true)} />
        </Suspense>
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
        <Suspense fallback={null}>
          <ImportSubPage
            onClose={() => setIsImportOpen(false)}
            onImportSuccess={() => {
              void reloadAllDomainStores({ includeSettings: false });
            }}
          />
        </Suspense>
      </SubPageShell>
    </div>
  );
};

export default SettingsSubPage;
