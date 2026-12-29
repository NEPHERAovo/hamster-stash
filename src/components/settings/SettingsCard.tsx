import React, { useState } from 'react';
import {
  SlidersHorizontalIcon as SlidersHorizontal,
  ReceiptIcon as ReceiptText,
  CalendarCheckIcon as CalendarClock,
  TargetIcon as Target,
  CoinsIcon as Coins,
  TagIcon as Tags,
  DatabaseIcon as Database,
  SquaresFourIcon as Blocks,
  TrashIcon as Trash2,
  ArrowsClockwiseIcon as RefreshCw,
  DownloadSimpleIcon as Download,
  FlaskIcon as Flask,
  ArrowUpRightIcon as ArrowUpRight,
  GithubLogoIcon as GithubLogo,
  CaretDownIcon as ChevronDown,
} from '@phosphor-icons/react';
import { isSandboxModeActive, setSandboxMode, resetSandboxData } from '../../core/db/schema';
import { useAccountStore } from '../../stores/useAccountStore';
import { useLedgerStore } from '../../stores/useLedgerStore';
import { clearAllDataAndRefresh } from '../../stores/appCoordinator';
import { useSyncStore } from '../../stores/useSyncStore';
import { toast } from '../../stores/useToastStore';
import { confirmAction } from '../../stores/useConfirmStore';
import { useThemeStore } from '../../stores/useThemeStore';
import { usePreferenceStore } from '../../stores/usePreferenceStore';
import { usePwaStore } from '../../stores/usePwaStore';
import { ThemeSelector } from '../ui/ThemeSelector';
import { SegToggle } from '../ui/SegToggle';
import { PaperModal } from '../ui/PaperModal';
import { PaperSwitch } from '../ui/PaperSwitch';
import { PaperButton } from '../ui/PaperButton';
import { PaperInput } from '../ui/PaperInput';
import { PaperChip } from '../ui/PaperChip';
import { SettingSection, SettingRow } from '../ui/SettingList';
import { ClearAllDataModal } from './ClearAllDataModal';
import { PwaInstallGuideModal } from './PwaInstallGuideModal';
import { BudgetConfigModal } from '../stats/BudgetConfigModal';
import { centsToYuan } from '../../domain/finance/balanceCalculator';
import { currentYearMonth } from '../../utils/date';
import { pluginManager } from '../../core/plugin/PluginManager';
import { usePluginUIStore } from '../../core/plugin/SlotStore';
import { PluginSlot } from '../../plugin-sdk/components/PluginSlot';
import { cn } from '../../utils/cn';

export interface SettingsCardProps {
  onOpenImport?: () => void;
  onOpenCategories?: () => void;
  onOpenDataManage?: () => void;
}

const UI_STYLE_OPTIONS: Array<{ value: 'modern' | 'paper'; label: string }> = [
  { value: 'modern', label: '液态玻璃' },
  { value: 'paper', label: '手帐拟物' },
];

const COLOR_MODE_OPTIONS: Array<{ value: 'light' | 'dark' | 'auto'; label: string }> = [
  { value: 'light', label: '浅色' },
  { value: 'dark', label: '深色' },
  { value: 'auto', label: '跟随系统' },
];

export const SettingsCard: React.FC<SettingsCardProps> = ({
  onOpenCategories,
  onOpenDataManage,
}) => {
  const accountCount = useAccountStore((s) => s.accounts.length);
  const transactionCount = useLedgerStore((s) => s.transactions.length);
  const uiStyle = useThemeStore((s) => s.uiStyle);
  const setUiStyle = useThemeStore((s) => s.setUiStyle);
  const colorMode = useThemeStore((s) => s.colorMode);
  const setColorMode = useThemeStore((s) => s.setColorMode);
  const majorThresholdYuan = usePreferenceStore((s) => s.majorThresholdYuan);
  const setMajorThresholdYuan = usePreferenceStore((s) => s.setMajorThresholdYuan);
  const isReimbursementEnabled = usePreferenceStore((s) => s.isReimbursementEnabled);
  const setReimbursementEnabled = usePreferenceStore((s) => s.setReimbursementEnabled);
  const isAmortizationEnabled = usePreferenceStore((s) => s.isAmortizationEnabled);
  const setAmortizationEnabled = usePreferenceStore((s) => s.setAmortizationEnabled);
  const isBudgetEnabled = usePreferenceStore((s) => s.isBudgetEnabled);
  const setBudgetEnabled = usePreferenceStore((s) => s.setBudgetEnabled);
  const monthlyBudgetCents = usePreferenceStore((s) => s.monthlyBudgetCents);
  const monthlyBudgetOverrides = usePreferenceStore((s) => s.monthlyBudgetOverrides);
  const saveBudgetConfig = usePreferenceStore((s) => s.saveBudgetConfig);
  const needRefresh = usePwaStore((s) => s.needRefresh);
  const isChecking = usePwaStore((s) => s.isChecking);
  const isInstalled = usePwaStore((s) => s.isInstalled);
  const installPrompt = usePwaStore((s) => s.installPrompt);
  const applyUpdate = usePwaStore((s) => s.applyUpdate);
  const checkForUpdates = usePwaStore((s) => s.checkForUpdates);
  const promptInstall = usePwaStore((s) => s.promptInstall);

  const [isMajorModalOpen, setIsMajorModalOpen] = useState(false);
  const [majorInput, setMajorInput] = useState(String(majorThresholdYuan));
  const [isBudgetModalOpen, setIsBudgetModalOpen] = useState(false);
  const [isAboutExpanded, setIsAboutExpanded] = useState(false);
  const [isClearAllOpen, setIsClearAllOpen] = useState(false);
  const [isInstallGuideOpen, setIsInstallGuideOpen] = useState(false);
  const pendingReviewCount = useSyncStore((s) => s.pendingReviewCount);

  const openMajorModal = () => {
    setMajorInput(String(majorThresholdYuan));
    setIsMajorModalOpen(true);
  };

  const handleSaveMajorThreshold = () => {
    const val = Number(majorInput.trim());
    if (!Number.isFinite(val) || val < 1) {
      toast.error('请输入大于等于 1 的有效金额');
      return;
    }
    setMajorThresholdYuan(Math.round(val));
    setIsMajorModalOpen(false);
  };

  const enabledPlugins = usePluginUIStore((s) => s.enabledPlugins);
  const plugins = pluginManager.getPlugins();

  const handleTogglePlugin = async (id: string, currentEnabled: boolean) => {
    try {
      if (currentEnabled) {
        await pluginManager.disablePlugin(id);
      } else {
        await pluginManager.enablePlugin(id);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '切换插件失败');
    }
  };

  const handleInstallClick = async () => {
    if (isInstalled) return;
    if (installPrompt) {
      const outcome = await promptInstall();
      if (outcome === 'accepted') return;
    }
    setIsInstallGuideOpen(true);
  };

  const handleClearAllData = async () => {
    await clearAllDataAndRefresh();
  };

  const handleResetSandbox = async () => {
    const confirmed = await confirmAction({
      title: '重置演示数据',
      message: '将清空当前沙盒内的修改并重新生成演示账单与账户，是否继续？',
      confirmText: '确认重置',
      cancelText: '取消',
      isDestructive: true,
    });
    if (!confirmed) return;
    await resetSandboxData();
  };

  return (
    <div className="mb-8 space-y-3.5 select-none">
      <SettingSection title="外观" uppercase>
        <div className="space-y-2 py-2.5">
          <div className="text-[13px] font-medium text-(--ink-primary)">外观风格</div>
          <SegToggle
            options={UI_STYLE_OPTIONS}
            value={uiStyle}
            onChange={setUiStyle}
            size="sm"
          />
        </div>

        <div className="space-y-2 py-2.5">
          <div className="text-[13px] font-medium text-(--ink-primary)">色彩模式</div>
          <SegToggle
            options={COLOR_MODE_OPTIONS}
            value={colorMode}
            onChange={setColorMode}
            size="sm"
          />
        </div>

        {uiStyle === 'paper' && (
          <div className="space-y-2 py-2.5">
            <div className="text-[13px] font-medium text-(--ink-primary)">配色主题</div>
            <ThemeSelector />
          </div>
        )}
      </SettingSection>

      <SettingSection title="记账偏好" uppercase>
        <SettingRow
          icon={<Tags className="stroke-1.75 size-3.5" />}
          title="分类管理"
          onClick={onOpenCategories}
          chevron
        />
        <SettingRow
          icon={<SlidersHorizontal className="stroke-1.75 size-3.5" />}
          title="大额阈值"
          value={<span>≥ ¥{majorThresholdYuan}</span>}
          onClick={openMajorModal}
          chevron
        />
        <SettingRow
          icon={<ReceiptText className="stroke-1.75 size-3.5" />}
          title="报销功能"
          right={
            <PaperSwitch
              checked={isReimbursementEnabled}
              onChange={(checked) => setReimbursementEnabled(checked)}
              aria-label="报销功能"
            />
          }
        />
        <SettingRow
          icon={<CalendarClock className="stroke-1.75 size-3.5" />}
          title="分期支出"
          right={
            <PaperSwitch
              checked={isAmortizationEnabled}
              onChange={(checked) => setAmortizationEnabled(checked)}
              aria-label="分期支出"
            />
          }
        />
        <SettingRow
          icon={<Target className="stroke-1.75 size-3.5" />}
          title="预算管理"
          right={
            <PaperSwitch
              checked={isBudgetEnabled}
              onChange={(checked) => {
                setBudgetEnabled(checked);
                if (checked && !monthlyBudgetCents) {
                  setIsBudgetModalOpen(true);
                }
              }}
              aria-label="预算管理"
            />
          }
        />
        {isBudgetEnabled && (
          <SettingRow
            icon={<Coins className="stroke-1.75 size-3.5" />}
            title="月度默认预算"
            value={<span>{monthlyBudgetCents ? `¥${centsToYuan(monthlyBudgetCents)}` : '未设置'}</span>}
            onClick={() => setIsBudgetModalOpen(true)}
            chevron
          />
        )}
      </SettingSection>

      <SettingSection title="数据" uppercase>
        <SettingRow
          icon={<Database className="stroke-1.75 size-3.5" />}
          title="数据与备份"
          value={
            pendingReviewCount > 0 ? (
              <span className="rounded-full bg-(--color-expense-bg) px-1.5 py-0.5 text-[10px] font-semibold text-(--color-expense)">
                待确认 {pendingReviewCount}
              </span>
            ) : undefined
          }
          onClick={onOpenDataManage}
          chevron
        />
      </SettingSection>

      <SettingSection title="应用与关于" uppercase>
        {isSandboxModeActive() && (
          <SettingRow
            icon={<Flask className="stroke-1.75 size-3.5" />}
            title="沙盒测试模式"
            right={
              <div className="flex items-center gap-2">
                <PaperButton
                  variant="ghost"
                  size="xs"
                  onClick={() => void handleResetSandbox()}
                >
                  重置演示数据
                </PaperButton>
                <PaperSwitch
                  checked={true}
                  onChange={(checked) => setSandboxMode(checked)}
                  aria-label="沙盒测试模式"
                />
              </div>
            }
          />
        )}
        {!isInstalled && (
          <SettingRow
            icon={<Download className="stroke-1.75 size-3.5" />}
            title="添加到桌面"
            value={
              installPrompt ? (
                <span className="rounded-full bg-(--color-income-bg) px-1.5 py-0.5 text-[10px] font-semibold text-(--color-income)">
                  直接安装
                </span>
              ) : (
                <span>安装指引</span>
              )
            }
            onClick={handleInstallClick}
            chevron
          />
        )}
        <SettingRow
          icon={<RefreshCw className={cn('stroke-1.75 size-3.5', isChecking && 'animate-spin')} />}
          title="检查更新"
          value={
            <>
              {needRefresh && (
                <span className="rounded-full bg-(--color-income-bg) px-1.5 py-0.5 text-[10px] font-semibold text-(--color-income)">
                  有新版本
                </span>
              )}
              {isChecking && <span>检查中...</span>}
            </>
          }
          onClick={async () => {
            if (needRefresh) {
              await applyUpdate();
              return;
            }
            const status = await checkForUpdates();
            if (status === 'update_available') {
              toast.info('发现新版本资源，请点击立即更新');
            } else if (status === 'up_to_date') {
              toast.success('当前已是最新版本');
            } else {
              toast.info('当前环境未启用离线缓存更新');
            }
          }}
        />
        <div>
          <SettingRow
            className="py-3"
            icon={
              <img
                src="/pwa-64x64.png"
                alt="仓鼠囤囤"
                className="size-full rounded-[inherit] object-cover"
              />
            }
            title="关于"
            value={<span>v{__APP_VERSION__}</span>}
            right={
              <ChevronDown
                className={cn(
                  'size-3.5 text-(--ink-tertiary) transition-transform duration-200',
                  isAboutExpanded && 'rotate-180'
                )}
              />
            }
            ariaExpanded={isAboutExpanded}
            onClick={() => setIsAboutExpanded((prev) => !prev)}
          />
          {isAboutExpanded && (
            <div className="space-y-2.5 pb-2.5 pl-10">
              <p className="font-mono text-[11px] leading-relaxed text-(--ink-tertiary)">
                个人账本 - 日常收支、物品收纳、资产管理。
              </p>
              <a
                href="https://github.com/NEPHERAovo/hamster-stash"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-(--badge-radius) bg-(--paper-sunken) px-2 py-1 font-mono text-[11px] text-(--ink-secondary) transition-colors hover:text-(--ink-primary)"
              >
                <GithubLogo className="size-3.5 shrink-0" aria-hidden="true" />
                <span>github.com/NEPHERAovo/hamster-stash</span>
                <ArrowUpRight className="size-3 shrink-0 text-(--ink-tertiary)" />
              </a>
              {!isSandboxModeActive() && (
                <div className="flex items-center justify-between border-t border-dashed border-(--rule-hairline)/70 pt-2 pr-1">
                  <div className="flex items-center gap-1.5 text-xs text-(--ink-secondary)">
                    <Flask className="stroke-1.75 size-3.5 text-(--ink-tertiary)" />
                    <span>沙盒测试模式</span>
                  </div>
                  <PaperSwitch
                    checked={false}
                    onChange={(checked) => setSandboxMode(checked)}
                    aria-label="沙盒测试模式"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </SettingSection>

      {plugins.length > 0 && (
        <SettingSection title="插件扩展">
          {plugins.map((p) => {
            const isEnabled = enabledPlugins[p.manifest.id] ?? p.manifest.defaultEnabled ?? true;
            return (
              <SettingRow
                key={p.manifest.id}
                icon={<Blocks className="stroke-1.75 size-3.5" />}
                title={
                  <div className="flex items-center gap-1.5">
                    <span className="truncate">{p.manifest.name}</span>
                    <span className="font-mono text-[10px] text-(--ink-tertiary)">
                      v{p.manifest.version}
                    </span>
                  </div>
                }
                right={
                  <PaperSwitch
                    checked={isEnabled}
                    onChange={() => handleTogglePlugin(p.manifest.id, isEnabled)}
                    aria-label={p.manifest.name}
                  />
                }
              />
            );
          })}
        </SettingSection>
      )}

      <PluginSlot name="settings.sections" />

      <SettingSection title="危险操作" uppercase danger>
        <SettingRow
          icon={<Trash2 className="stroke-1.75 size-3.5" />}
          title="清空所有数据"
          danger
          chevron
          onClick={() => setIsClearAllOpen(true)}
        />
      </SettingSection>

      <PaperModal
        isOpen={isMajorModalOpen}
        onClose={() => setIsMajorModalOpen(false)}
        title="大额阈值"
      >
        <div className="space-y-4 p-4">
          <div className="flex flex-wrap gap-2">
            {[100, 200, 500, 1000, 2000].map((preset) => (
              <PaperChip
                key={preset}
                selected={Number(majorInput) === preset}
                onClick={() => setMajorInput(String(preset))}
              >
                ¥{preset}
              </PaperChip>
            ))}
          </div>

          <div className="space-y-1.5">
            <label className="font-mono text-xs text-(--ink-tertiary)">自定义金额</label>
            <PaperInput
              type="number"
              inputMode="numeric"
              min={1}
              value={majorInput}
              onChange={(e) => setMajorInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.key === 'Process' || e.keyCode === 229) return;
                if (e.key === 'Enter') handleSaveMajorThreshold();
              }}
              placeholder="输入金额"
              leftIcon={<span className="font-mono text-sm text-(--ink-tertiary)">¥</span>}
              inputClassName="font-mono font-semibold"
            />
          </div>

          <div className="flex items-center gap-2 pt-1">
            <PaperButton
              type="button"
              variant="sunken"
              className="flex-1"
              onClick={() => setIsMajorModalOpen(false)}
            >
              取消
            </PaperButton>
            <PaperButton
              type="button"
              variant="primary"
              className="flex-1"
              onClick={handleSaveMajorThreshold}
            >
              保存
            </PaperButton>
          </div>
        </div>
      </PaperModal>

      <ClearAllDataModal
        isOpen={isClearAllOpen}
        transactionCount={transactionCount}
        accountCount={accountCount}
        onClose={() => setIsClearAllOpen(false)}
        onRequestBackup={() => {
          setIsClearAllOpen(false);
          onOpenDataManage?.();
        }}
        onConfirmClear={handleClearAllData}
      />

      <PwaInstallGuideModal
        isOpen={isInstallGuideOpen}
        onClose={() => setIsInstallGuideOpen(false)}
      />

      <BudgetConfigModal
        isOpen={isBudgetModalOpen}
        onClose={() => setIsBudgetModalOpen(false)}
        targetMonth={currentYearMonth()}
        monthlyBudgetCents={monthlyBudgetCents}
        monthlyBudgetOverrides={monthlyBudgetOverrides}
        allowScopeToggle={false}
        onSave={saveBudgetConfig}
      />
    </div>
  );
};

export default SettingsCard;
