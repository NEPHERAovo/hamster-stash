import React, { useEffect, useId, useRef, useState } from 'react';
import {
  CloudIcon as Cloud,
  ArrowsClockwiseIcon as RefreshCw,
  CaretDownIcon as ChevronDown,
  CaretUpIcon as ChevronUp,
  EyeIcon as Eye,
  EyeSlashIcon as EyeSlash,
  DownloadSimpleIcon as Download,
  LockSimpleIcon as LockSimple,
} from '@phosphor-icons/react';
import type { SyncRollbackSnapshotSummary } from '../../domain/sync/syncService';
import type { SyncDiffPlan, SyncResolutionChoice } from '../../domain/sync/diffMerger';
import type { WebDavConfig } from '../../domain/sync/webdavClient';
import { useSyncStore } from '../../stores/useSyncStore';
import {
  disableSystemKeyGate,
  hasRegisteredSystemKey,
  isPlatformAuthenticatorSupported,
  registerSystemKeyGate,
  resetSystemKeyGate,
  verifySystemKeyGate,
} from '../../utils/credentialVault';
import { reloadAllDomainStores } from '../../stores/appCoordinator';
import { toast } from '../../stores/useToastStore';
import { confirmAction } from '../../stores/useConfirmStore';
import { SyncReviewModal } from './SyncReviewModal';
import { PaperButton } from '../ui/PaperButton';
import { PaperCard } from '../ui/PaperCard';
import { PaperIconButton } from '../ui/PaperIconButton';
import { PaperInput } from '../ui/PaperInput';
import { PaperSwitch } from '../ui/PaperSwitch';
import { cn } from '../../utils/cn';
import {
  EMPTY_WEBDAV_DRAFT,
  PLACEHOLDER_URL_PATTERN,
  areConfigsEqual,
  formatSyncTime,
  parseHeaders,
  type WebDavDraft,
} from './webdav/webdavHelpers';
import { WebDavConfigForm } from './webdav/WebDavConfigForm';
import { WebDavRollbackList } from './webdav/WebDavRollbackList';
import { WebDavGuideModal } from './webdav/WebDavGuideModal';

function normalizeWebDavConfig(config: WebDavConfig): WebDavConfig {
  return {
    url: (config.url || '').trim(),
    username: (config.username || '').trim(),
    password: (config.password || '').trim(),
    syncPath: config.syncPath?.trim() || undefined,
    proxyMode: config.proxyMode || 'builtin',
    customProxyUrl: config.proxyMode === 'custom' ? config.customProxyUrl?.trim() : undefined,
    customHeaders: config.proxyMode === 'custom' ? config.customHeaders : undefined,
  };
}

export const WebDavSyncSection: React.FC = () => {
  const usernameInputId = useId();
  const passwordInputId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [draft, setDraft] = useState<WebDavDraft>(EMPTY_WEBDAV_DRAFT);
  const [showPassword, setShowPassword] = useState(false);
  const [savedConfig, setSavedConfig] = useState<WebDavConfig | null>(null);
  const [guideModal, setGuideModal] = useState<null | 'worker' | 'decrypt'>(null);
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(false);
  const [testStatus, setTestStatus] = useState<'idle' | 'ok' | 'error'>('idle');
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [autoSyncDaily, setAutoSyncDaily] = useState(false);
  const [syncAttachments, setSyncAttachments] = useState(false);
  const [encryptionEnabled, setEncryptionEnabled] = useState(false);
  const [encryptionPassphrase, setEncryptionPassphrase] = useState('');
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [isSecretsUnlocked, setIsSecretsUnlocked] = useState(false);
  const [passkeySupported, setPasskeySupported] = useState(false);
  const [passkeyEnabled, setPasskeyEnabled] = useState(false);
  const [isUpdatingPasskey, setIsUpdatingPasskey] = useState(false);

  const pendingUnlockRef = useRef<Promise<boolean> | null>(null);
  const passphraseSaveTimerRef = useRef<number | null>(null);
  const passphraseInputRef = useRef<HTMLInputElement>(null);
  const latestEncryptionRef = useRef({ enabled: false, passphrase: '' });

  const [isTesting, setIsTesting] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [reviewPlan, setReviewPlan] = useState<SyncDiffPlan | null>(null);
  const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
  const [rollbackSnapshots, setRollbackSnapshots] = useState<SyncRollbackSnapshotSummary[]>([]);
  const [isRollbackOpen, setIsRollbackOpen] = useState(false);
  const [restoringSnapshotId, setRestoringSnapshotId] = useState<string | null>(null);
  const [isConfigLoaded, setIsConfigLoaded] = useState(false);
  const [canAnimateSwitches, setCanAnimateSwitches] = useState(false);

  const clearPassphraseTimer = () => {
    if (passphraseSaveTimerRef.current !== null) {
      window.clearTimeout(passphraseSaveTimerRef.current);
      passphraseSaveTimerRef.current = null;
    }
  };

  useEffect(() => {
    let mounted = true;
    void Promise.all([isPlatformAuthenticatorSupported(), hasRegisteredSystemKey()]).then(
      ([supported, registered]) => {
        if (!mounted) return;
        setPasskeySupported(supported);
        setPasskeyEnabled(supported && registered);
      }
    );
    void useSyncStore.getState().listRollbackSnapshots().then((list) => {
      if (mounted && Array.isArray(list)) setRollbackSnapshots(list);
    });
    void useSyncStore
      .getState()
      .getWebDavConfig()
      .then((res) => {
        if (!mounted) return;
        const { config } = res;
        if (config) {
          setSavedConfig(normalizeWebDavConfig(config));
          const hasHeaders = Boolean(config.customHeaders && Object.keys(config.customHeaders).length > 0);
          setDraft({
            url: config.url || '',
            username: config.username || '',
            password: config.password || '',
            syncPath: config.syncPath || '',
            proxyMode: config.proxyMode || 'builtin',
            customProxyUrl: config.customProxyUrl || '',
            customHeadersText: hasHeaders
              ? Object.entries(config.customHeaders!)
                  .map(([k, v]) => `${k}: ${v}`)
                  .join('\n')
              : '',
          });
          setIsAdvancedOpen(
            config.proxyMode === 'custom' ||
              Boolean(config.customProxyUrl) ||
              hasHeaders ||
              Boolean(config.syncPath && config.syncPath !== 'hamsterstash')
          );
        } else {
          setSavedConfig(null);
        }
        if (res.lastSyncAt) setLastSyncAt(res.lastSyncAt);
        setAutoSyncDaily(res.autoSyncDaily);
        setSyncAttachments(res.syncAttachments);
        const nextEncEnabled = Boolean(res.encryptionEnabled);
        const nextEncPass = res.encryptionPassphrase || '';
        setEncryptionEnabled(nextEncEnabled);
        setEncryptionPassphrase(nextEncPass);
        latestEncryptionRef.current = { enabled: nextEncEnabled, passphrase: nextEncPass };
        const pending = useSyncStore.getState().getPendingReview();
        if (pending?.plan) {
          setReviewPlan(pending.plan);
          setIsReviewModalOpen(true);
        }
        setIsConfigLoaded(true);
      });
    return () => {
      mounted = false;
      if (passphraseSaveTimerRef.current !== null) {
        clearPassphraseTimer();
        const { enabled, passphrase } = latestEncryptionRef.current;
        void useSyncStore.getState().setEncryptionConfig(enabled, passphrase.trim());
      }
    };
  }, []);

  useEffect(() => {
    if (!isConfigLoaded) return;
    const frameId = requestAnimationFrame(() => setCanAnimateSwitches(true));
    return () => cancelAnimationFrame(frameId);
  }, [isConfigLoaded]);

  const currentConfig = normalizeWebDavConfig({
    url: draft.url,
    username: draft.username,
    password: draft.password,
    syncPath: draft.syncPath,
    proxyMode: draft.proxyMode,
    customProxyUrl: draft.customProxyUrl,
    customHeaders: draft.proxyMode === 'custom' ? parseHeaders(draft.customHeadersText) : undefined,
  });

  const handlePatchDraft = (patch: Partial<WebDavDraft>, resetTestStatus = false) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    if (resetTestStatus) setTestStatus('idle');
  };

  const toggleSyncFlag = async (
    current: boolean,
    setter: React.Dispatch<React.SetStateAction<boolean>>,
    persist: (next: boolean) => Promise<void>,
    missingMsg: string,
    errorMsg: string
  ) => {
    const next = !current;
    if (next && (!currentConfig.url || !currentConfig.username || !currentConfig.password)) {
      toast.warning(missingMsg);
      setIsOpen(true);
      return;
    }
    setter(next);
    try {
      await persist(next);
    } catch {
      setter(!next);
      toast.error(errorMsg);
    }
  };

  const ensureSecretsUnlocked = async (): Promise<boolean> => {
    if (!passkeyEnabled || isSecretsUnlocked) return true;
    if (!pendingUnlockRef.current) {
      pendingUnlockRef.current = verifySystemKeyGate().finally(() => {
        pendingUnlockRef.current = null;
      });
    }
    const verified = await pendingUnlockRef.current;
    if (!verified) {
      toast.warning('系统身份验证未通过，若原 Passkey 已删除可点击「重置」清空密码后重设');
      return false;
    }
    setIsSecretsUnlocked(true);
    return true;
  };

  const toggleSecretReveal = async (
    isShown: boolean,
    setter: React.Dispatch<React.SetStateAction<boolean>>
  ) => {
    if (!isShown && !(await ensureSecretsUnlocked())) return;
    setter((prev) => !prev);
  };

  const handleTogglePasskey = async () => {
    if (isUpdatingPasskey) return;
    setIsUpdatingPasskey(true);
    try {
      if (!passkeyEnabled) {
        if (!(await registerSystemKeyGate())) {
          toast.warning('系统身份验证未通过');
          return;
        }
        setPasskeyEnabled(true);
        setShowPassword(false);
        setShowPassphrase(false);
        setIsSecretsUnlocked(false);
        return;
      }
      if (!(await ensureSecretsUnlocked())) return;
      await disableSystemKeyGate();
      setPasskeyEnabled(false);
      setIsSecretsUnlocked(false);
    } catch {
      toast.error('更新 Passkey 设置失败');
    } finally {
      setIsUpdatingPasskey(false);
    }
  };

  const handleResetSystemGate = async () => {
    const confirmed = await confirmAction({
      title: '重置 Passkey',
      message: '重置 Passkey 将清空本地已保存的 WebDAV 密码与端到端加密口令，之后可重新填写并绑定新的系统验证。是否继续？',
      confirmText: '清空并重置',
      cancelText: '取消',
      isDestructive: true,
    });
    if (!confirmed) return;

    try {
      clearPassphraseTimer();
      await useSyncStore.getState().clearStoredSecrets();
      await resetSystemKeyGate();
      handlePatchDraft({ password: '' });
      setSavedConfig((prev) => (prev ? { ...prev, password: '' } : null));
      setEncryptionPassphrase('');
      setEncryptionEnabled(false);
      latestEncryptionRef.current = { enabled: false, passphrase: '' };
      setShowPassword(false);
      setShowPassphrase(false);
      setIsSecretsUnlocked(false);
      setPasskeyEnabled(false);
      toast.success('已重置 Passkey 并清空本地密码');
    } catch {
      toast.error('重置 Passkey 失败');
    }
  };

  const persistEncryptionConfig = async (enabled: boolean, passphrase: string) => {
    try {
      await useSyncStore.getState().setEncryptionConfig(enabled, passphrase.trim());
    } catch {
      toast.error('保存加密设置失败');
    }
  };

  const handleToggleEncryption = async () => {
    const next = !encryptionEnabled;
    setEncryptionEnabled(next);
    latestEncryptionRef.current = { enabled: next, passphrase: encryptionPassphrase };
    clearPassphraseTimer();
    try {
      await useSyncStore.getState().setEncryptionConfig(next, encryptionPassphrase.trim());
    } catch {
      setEncryptionEnabled(!next);
      latestEncryptionRef.current = { enabled: !next, passphrase: encryptionPassphrase };
      toast.error('保存加密设置失败');
    }
  };

  const validateWebDavConfig = (options: {
    missingMsg: string;
    openOnError?: boolean;
    checkEncryption?: boolean;
  }): boolean => {
    if (!currentConfig.url || !currentConfig.username || !currentConfig.password) {
      toast.error(options.missingMsg);
      if (options.openOnError) setIsOpen(true);
      return false;
    }
    if (PLACEHOLDER_URL_PATTERN.test(currentConfig.url)) {
      toast.error('请先将服务器地址中的占位符替换为真实地址');
      if (options.openOnError) setIsOpen(true);
      return false;
    }
    if (options.checkEncryption && encryptionEnabled && !encryptionPassphrase.trim()) {
      toast.error('请先设置端到端加密口令');
      passphraseInputRef.current?.focus();
      return false;
    }
    return true;
  };

  const persistCurrentConfig = async () => {
    await useSyncStore.getState().saveWebDavConfig(currentConfig, {
      autoSyncDaily,
      syncAttachments,
      encryptionEnabled,
      encryptionPassphrase: encryptionPassphrase.trim(),
    });
    setSavedConfig({ ...currentConfig });
  };

  const handleSave = async () => {
    if (!validateWebDavConfig({ missingMsg: '请填写完整的 WebDAV 地址、账号与密码', checkEncryption: true })) {
      return;
    }
    clearPassphraseTimer();
    setIsSaving(true);
    try {
      await persistCurrentConfig();
      toast.success('WebDAV 配置已保存');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存配置失败');
    } finally {
      setIsSaving(false);
    }
  };

  const handleTest = async () => {
    if (!validateWebDavConfig({ missingMsg: '请先填写服务器地址、账号和密码' })) return;
    setIsTesting(true);
    setTestStatus('idle');
    try {
      const ok = await useSyncStore.getState().testWebDavConnection(currentConfig);
      setTestStatus(ok ? 'ok' : 'error');
      if (ok) toast.success('WebDAV 连接成功');
      else toast.error('WebDAV 连接失败，请检查配置与网络');
    } catch (err) {
      setTestStatus('error');
      toast.error(err instanceof Error ? err.message : '连接失败，请检查配置与网络');
    } finally {
      setIsTesting(false);
    }
  };

  const reloadAfterSync = async () => {
    await reloadAllDomainStores({ includeSettings: true, syncPlugins: true });
    const list = await useSyncStore.getState().listRollbackSnapshots();
    if (Array.isArray(list)) setRollbackSnapshots(list);
  };

  const handleRestoreSnapshot = async (snapshot: SyncRollbackSnapshotSummary) => {
    if (restoringSnapshotId) return;
    const confirmed = await confirmAction({
      title: '回滚至同步前快照',
      message: `将本地账本恢复至 ${formatSyncTime(snapshot.createdAt)} 同步前状态（${snapshot.transactionCount} 笔流水），当前本地未同步修改会被覆盖。是否继续？`,
      confirmText: '确认回滚',
      cancelText: '取消',
      isDestructive: true,
    });
    if (!confirmed) return;

    setRestoringSnapshotId(snapshot.id);
    try {
      await useSyncStore.getState().restoreRollbackSnapshot(snapshot.id);
      await reloadAllDomainStores({ includeSettings: true, syncPlugins: true });
      toast.success('已回滚至同步前数据');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '回滚失败');
    } finally {
      setRestoringSnapshotId(null);
    }
  };

  const handleSync = async () => {
    if (
      !validateWebDavConfig({
        missingMsg: '请先配置 WebDAV 服务器信息',
        openOnError: true,
        checkEncryption: true,
      })
    ) {
      return;
    }

    clearPassphraseTimer();
    setIsSyncing(true);
    try {
      await persistCurrentConfig();
      const prep = await useSyncStore.getState().prepareWebDavSync(currentConfig, {
        syncAttachments,
        encryptionEnabled,
        encryptionPassphrase: encryptionPassphrase.trim(),
      });

      if (prep.status === 'needs_review' && prep.plan) {
        setReviewPlan(prep.plan);
        setIsReviewModalOpen(true);
        return;
      }

      if (prep.stats && prep.stats.addedLocal + prep.stats.updatedLocal + prep.stats.deletedLocal > 0) {
        await reloadAfterSync();
      }
      setLastSyncAt(new Date().toISOString());
      toast.success(prep.message);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'WebDAV 同步失败');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleConfirmReview = async (resolutions: Record<string, SyncResolutionChoice>) => {
    if (!reviewPlan) return;
    try {
      const res = await useSyncStore.getState().commitWebDavSync(reviewPlan, resolutions, currentConfig, {
        syncAttachments,
      });
      setIsReviewModalOpen(false);
      setReviewPlan(null);
      if (res.changedLocal) {
        await reloadAfterSync();
      }
      setLastSyncAt(new Date().toISOString());
      toast.success(res.message);
    } catch (err) {
      if (!useSyncStore.getState().getPendingReview()) {
        setIsReviewModalOpen(false);
        setReviewPlan(null);
      }
      toast.error(err instanceof Error ? err.message : '确认同步失败');
    }
  };

  const isConfigured = Boolean(savedConfig?.url && savedConfig?.username && savedConfig?.password);
  const hasDraftInput = Boolean(draft.url.trim() || draft.username.trim() || draft.password.trim());
  const isDirty = isConfigured ? !areConfigsEqual(savedConfig, currentConfig) : hasDraftInput;
  const pendingReviewCount = reviewPlan
    ? reviewPlan.conflictItems.length + reviewPlan.incomingItems.length
    : 0;
  const hasEncryptionPassphrase = Boolean(encryptionPassphrase.trim());
  const showPasskeyRevealLock = passkeyEnabled && !isSecretsUnlocked;

  let primaryHeaderAction: React.ReactNode;
  if (pendingReviewCount > 0) {
    primaryHeaderAction = (
      <PaperButton variant="accent" size="xs" onClick={() => setIsReviewModalOpen(true)}>
        待确认 ({pendingReviewCount})
      </PaperButton>
    );
  } else if (isConfigured) {
    primaryHeaderAction = (
      <PaperButton
        variant="secondary"
        size="xs"
        onClick={handleSync}
        disabled={isSyncing}
        leftIcon={<RefreshCw className={cn('size-3', isSyncing && 'animate-spin')} />}
      >
        {isSyncing ? '同步中' : '立即同步'}
      </PaperButton>
    );
  } else {
    primaryHeaderAction = (
      <PaperButton variant="secondary" size="xs" onClick={() => setIsOpen(true)}>
        去配置
      </PaperButton>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="px-1 pt-1 font-mono text-xs tracking-wider text-(--ink-tertiary)">
        <span>云端同步</span>
      </div>

      <PaperCard rounded="lg" padding="none" className="overflow-hidden px-3.5 py-3 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <div
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 select-none"
            onClick={() => setIsOpen(!isOpen)}
          >
            <div className="flex size-7 shrink-0 items-center justify-center rounded-(--badge-radius) bg-(--paper-sunken) text-(--ink-secondary)">
              <Cloud className="stroke-1.75 size-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[13px] font-medium text-(--ink-primary)">云端备份</span>
                <span className="rounded bg-(--paper-sunken) px-1.5 py-px font-mono text-[9px] font-medium text-(--ink-tertiary)">
                  WebDAV
                </span>
                {encryptionEnabled && hasEncryptionPassphrase && (
                  <LockSimple className="size-3 shrink-0 text-(--color-income)" aria-label="已开启端到端加密" />
                )}
                {encryptionEnabled && !hasEncryptionPassphrase && (
                  <span className="rounded-(--badge-radius) bg-(--color-expense-bg) px-1.5 py-px font-mono text-[9px] font-semibold text-(--color-expense)">
                    待设口令
                  </span>
                )}
                {isDirty && (
                  <span className="rounded-(--badge-radius) bg-(--color-accent-bg) px-1.5 py-px font-mono text-[9px] font-semibold text-(--color-accent)">
                    未保存
                  </span>
                )}
              </div>
              <div className="mt-0.5 truncate font-mono text-[10px] text-(--ink-tertiary)">
                {isConfigured ? formatSyncTime(lastSyncAt) : '未配置'}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {primaryHeaderAction}
            <PaperIconButton
              icon={isOpen ? ChevronUp : ChevronDown}
              size="sm"
              variant="ghost"
              onClick={() => setIsOpen(!isOpen)}
              title={isOpen ? '收起配置' : '展开配置'}
              aria-label={isOpen ? '收起配置' : '展开配置'}
            />
          </div>
        </div>

        {isOpen && (
          <WebDavConfigForm
            usernameInputId={usernameInputId}
            passwordInputId={passwordInputId}
            draft={draft}
            showPassword={showPassword}
            showPasskeyRevealLock={showPasskeyRevealLock}
            isAdvancedOpen={isAdvancedOpen}
            testStatus={testStatus}
            isTesting={isTesting}
            isSaving={isSaving}
            isSyncing={isSyncing}
            onPatchDraft={handlePatchDraft}
            onTogglePasswordReveal={() => void toggleSecretReveal(showPassword, setShowPassword)}
            onToggleAdvanced={() => setIsAdvancedOpen((prev) => !prev)}
            onOpenWorkerGuide={() => setGuideModal('worker')}
            onTest={handleTest}
            onSave={handleSave}
          />
        )}

        {isConfigured && (
          <>
            <div className="mt-2.5 flex items-center justify-between pt-2.5 select-none rule-dashed-t">
              <span className="text-[13px] font-medium text-(--ink-primary)">每日自动同步</span>
              <PaperSwitch
                checked={autoSyncDaily}
                animate={canAnimateSwitches}
                onChange={() =>
                  void toggleSyncFlag(
                    autoSyncDaily,
                    setAutoSyncDaily,
                    (n) => useSyncStore.getState().setAutoSyncDaily(n),
                    '请先填写并保存 WebDAV 配置后再开启自动同步',
                    '保存自动同步设置失败'
                  )
                }
                aria-label="每日自动同步"
              />
            </div>

            <div className="mt-2.5 flex items-center justify-between pt-2.5 select-none rule-dashed-t">
              <span className="text-[13px] font-medium text-(--ink-primary)">备份凭证附件</span>
              <PaperSwitch
                checked={syncAttachments}
                animate={canAnimateSwitches}
                onChange={() =>
                  void toggleSyncFlag(
                    syncAttachments,
                    setSyncAttachments,
                    (n) => useSyncStore.getState().setSyncAttachments(n),
                    '请先填写并保存 WebDAV 配置后再开启附件备份',
                    '保存附件备份设置失败'
                  )
                }
                aria-label="备份凭证附件"
              />
            </div>

            <div className="mt-2.5 pt-2.5 select-none rule-dashed-t">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-medium text-(--ink-primary)">端到端加密</span>
                <PaperSwitch
                  checked={encryptionEnabled}
                  animate={canAnimateSwitches}
                  onChange={handleToggleEncryption}
                  aria-label="端到端加密"
                />
              </div>

              {encryptionEnabled && (
                <div className="mt-2.5 space-y-2">
                  <PaperInput
                    ref={passphraseInputRef}
                    type={showPassphrase ? 'text' : 'password'}
                    autoComplete="one-time-code"
                    data-1p-ignore="true"
                    data-lpignore="true"
                    placeholder="设置同步加密口令"
                    value={encryptionPassphrase}
                    onChange={(e) => {
                      const nextPassphrase = e.target.value;
                      setEncryptionPassphrase(nextPassphrase);
                      latestEncryptionRef.current = { enabled: encryptionEnabled, passphrase: nextPassphrase };
                      clearPassphraseTimer();
                      passphraseSaveTimerRef.current = window.setTimeout(() => {
                        passphraseSaveTimerRef.current = null;
                        void persistEncryptionConfig(encryptionEnabled, nextPassphrase);
                      }, 300);
                    }}
                    onBlur={() => {
                      if (passphraseSaveTimerRef.current !== null) {
                        clearPassphraseTimer();
                        void persistEncryptionConfig(encryptionEnabled, encryptionPassphrase);
                      }
                    }}
                    className="h-9 text-xs"
                    rightIcon={
                      <div className="-mr-1 flex items-center gap-0.5">
                        {showPasskeyRevealLock && !showPassphrase && (
                          <LockSimple className="size-3 text-(--ink-faint)" aria-hidden="true" />
                        )}
                        <PaperIconButton
                          type="button"
                          icon={showPassphrase ? EyeSlash : Eye}
                          size="sm"
                          variant="ghost"
                          onClick={() => void toggleSecretReveal(showPassphrase, setShowPassphrase)}
                          title={showPassphrase ? '隐藏加密口令' : '显示加密口令'}
                          aria-label={showPassphrase ? '隐藏加密口令' : '显示加密口令'}
                          className="size-5.5"
                        />
                      </div>
                    }
                  />

                  <div className="flex items-center justify-between gap-2 px-0.5 text-[11px]">
                    <PaperButton
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => setGuideModal('decrypt')}
                      className="h-auto border-0 p-0 text-[11px] font-medium text-(--ink-secondary) hover:bg-transparent hover:text-(--ink-primary)"
                    >
                      异地离线解密说明
                    </PaperButton>
                    <a
                      href="/decrypt.html"
                      download="decrypt.html"
                      className="inline-flex items-center gap-1 font-medium text-(--color-accent) hover:underline"
                    >
                      <Download className="size-3" />
                      下载 decrypt.html
                    </a>
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        <WebDavRollbackList
          snapshots={rollbackSnapshots}
          isOpen={isRollbackOpen}
          restoringSnapshotId={restoringSnapshotId}
          isSyncing={isSyncing}
          onToggleOpen={() => setIsRollbackOpen((prev) => !prev)}
          onRestore={handleRestoreSnapshot}
        />

        {isConfigured && passkeySupported && (
          <div className="mt-2.5 flex items-center justify-between pt-2.5 select-none rule-dashed-t">
            <span className="text-[13px] font-medium text-(--ink-primary)">查看密码需系统验证</span>
            <div className="flex items-center gap-2">
              {passkeyEnabled && (
                <PaperButton
                  variant="ghost"
                  size="xs"
                  onClick={handleResetSystemGate}
                  disabled={isSaving || isSyncing || isUpdatingPasskey}
                  className="h-6 px-1.5 text-[11px] text-(--color-expense)"
                >
                  重置
                </PaperButton>
              )}
              <PaperSwitch
                checked={passkeyEnabled}
                animate={canAnimateSwitches}
                onChange={handleTogglePasskey}
                disabled={isUpdatingPasskey}
                aria-label="查看密码需系统验证"
              />
            </div>
          </div>
        )}
      </PaperCard>

      <WebDavGuideModal guideModal={guideModal} onClose={() => setGuideModal(null)} />

      <SyncReviewModal
        isOpen={Boolean(reviewPlan) && isReviewModalOpen}
        plan={reviewPlan}
        onClose={() => setIsReviewModalOpen(false)}
        onConfirm={handleConfirmReview}
      />
    </div>
  );
};
