import React, { useEffect, useId, useRef, useState } from 'react';
import {
  CloudIcon as Cloud,
  ArrowsClockwiseIcon as RefreshCw,
  CaretDownIcon as ChevronDown,
  CaretUpIcon as ChevronUp,
  CheckIcon as Check,
  PlugsConnectedIcon as PlugZap,
  EyeIcon as Eye,
  EyeSlashIcon as EyeSlash,
  DownloadSimpleIcon as Download,
  ClockCounterClockwiseIcon as History,
  LockSimpleIcon as LockSimple,
} from '@phosphor-icons/react';
import {
  syncService,
  type SyncRollbackSnapshotSummary,
} from '../../domain/sync/syncService';
import type { SyncDiffPlan, SyncResolutionChoice } from '../../domain/sync/diffMerger';
import { webdavClient, type WebDavConfig, type WebDavProxyMode } from '../../domain/sync/webdavClient';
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
import { PaperChip } from '../ui/PaperChip';
import { PaperIconButton } from '../ui/PaperIconButton';
import { PaperInput } from '../ui/PaperInput';
import { PaperModal } from '../ui/PaperModal';
import { PaperSwitch } from '../ui/PaperSwitch';
import { SegToggle } from '../ui/SegToggle';
import { cn } from '../../utils/cn';
import { formatMonthDayTime } from '../../utils/date';

interface WebDavPreset {
  name: string;
  url: string;
  syncPath: string;
  proxyMode: WebDavProxyMode;
  match: (url: string) => boolean;
}

const WEBDAV_PRESETS: WebDavPreset[] = [
  {
    name: '坚果云',
    url: 'https://dav.jianguoyun.com/dav/',
    syncPath: 'hamsterstash',
    proxyMode: 'builtin',
    match: (u) => u.includes('jianguoyun.com'),
  },
  {
    name: 'Alist',
    url: 'http://localhost:5244/dav/',
    syncPath: 'hamsterstash',
    proxyMode: 'direct',
    match: (u) => u.includes(':5244'),
  },
  {
    name: 'InfiniCLOUD',
    url: 'https://ACCOUNT.teracloud.jp/dav/',
    syncPath: 'hamsterstash',
    proxyMode: 'builtin',
    match: (u) => u.includes('teracloud.jp'),
  },
  {
    name: 'Nextcloud',
    url: 'https://cloud.example.com/remote.php/dav/files/USER/',
    syncPath: 'hamsterstash',
    proxyMode: 'direct',
    match: (u) => u.includes('/remote.php/dav/'),
  },
  {
    name: '群晖 NAS',
    url: 'https://nas-ip:5006/home/',
    syncPath: 'hamsterstash',
    proxyMode: 'direct',
    match: (u) => u.includes(':5006'),
  },
];

const PLACEHOLDER_URL_PATTERN = /(?:ACCOUNT\.teracloud\.jp|cloud\.example\.com|\/files\/USER\/|\/\/nas-ip[:/])/;

const WORKER_SCRIPT_SNIPPET = `export default {
  async fetch(req) {
    if (req.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET,HEAD,POST,PUT,DELETE,OPTIONS,PROPFIND,MKCOL,MOVE,COPY,LOCK,UNLOCK',
          'Access-Control-Allow-Headers': '*',
        }
      });
    }
    const target = req.headers.get('x-target-url') || new URL(req.url).searchParams.get('url');
    if (!target) return new Response('Missing target', { status: 400 });
    const h = new Headers(req.headers);
    h.set('Host', new URL(target).host);
    const resp = await fetch(target, { method: req.method, headers: h, body: req.body });
    const rh = new Headers(resp.headers);
    rh.set('Access-Control-Allow-Origin', '*');
    rh.set('Access-Control-Allow-Headers', '*');
    rh.delete('www-authenticate');
    return new Response(resp.body, { status: resp.status, headers: rh });
  }
};`;

function areConfigsEqual(a: WebDavConfig | null, b: WebDavConfig): boolean {
  if (!a) return false;
  const headersA = JSON.stringify(a.customHeaders || {});
  const headersB = JSON.stringify(b.customHeaders || {});
  return (
    (a.url || '') === (b.url || '') &&
    (a.username || '') === (b.username || '') &&
    (a.password || '') === (b.password || '') &&
    (a.syncPath || '') === (b.syncPath || '') &&
    (a.proxyMode || 'builtin') === (b.proxyMode || 'builtin') &&
    (a.customProxyUrl || '') === (b.customProxyUrl || '') &&
    headersA === headersB
  );
}

function parseHeaders(text: string): Record<string, string> | undefined {
  const trimmed = text.trim();
  if (!trimmed) return undefined;
  try {
    const json = JSON.parse(trimmed);
    if (typeof json === 'object' && json !== null) {
      const result: Record<string, string> = {};
      for (const [k, v] of Object.entries(json)) {
        if (k.trim() && v) result[k.trim()] = String(v).trim();
      }
      return Object.keys(result).length > 0 ? result : undefined;
    }
  } catch {
    const result: Record<string, string> = {};
    for (const line of trimmed.split('\n')) {
      const idx = line.indexOf(':');
      if (idx > 0) {
        const k = line.slice(0, idx).trim();
        const v = line.slice(idx + 1).trim();
        if (k && v) result[k] = v;
      }
    }
    return Object.keys(result).length > 0 ? result : undefined;
  }
  return undefined;
}

export const WebDavSyncSection: React.FC = () => {
  const usernameInputId = useId();
  const passwordInputId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [url, setUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [syncPath, setSyncPath] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [proxyMode, setProxyMode] = useState<WebDavProxyMode>('builtin');
  const [customProxyUrl, setCustomProxyUrl] = useState('');
  const [customHeadersText, setCustomHeadersText] = useState('');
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

  useEffect(() => {
    let mounted = true;
    void Promise.all([isPlatformAuthenticatorSupported(), hasRegisteredSystemKey()]).then(
      ([supported, registered]) => {
        if (!mounted) return;
        setPasskeySupported(supported);
        setPasskeyEnabled(supported && registered);
      }
    );
    void syncService.listRollbackSnapshots?.().then((list) => {
      if (!mounted || !Array.isArray(list)) return;
      setRollbackSnapshots(list);
    });
    void syncService
      .getWebDavConfig()
      .then(
        ({
          config,
          lastSyncAt: lastSync,
          autoSyncDaily: autoDaily,
          syncAttachments: syncAtt,
          encryptionEnabled: encEnabled,
          encryptionPassphrase: encPass,
        }) => {
          if (!mounted) return;
          if (config) {
            setSavedConfig({
              url: (config.url || '').trim(),
              username: (config.username || '').trim(),
              password: (config.password || '').trim(),
              syncPath: config.syncPath?.trim() || undefined,
              proxyMode: config.proxyMode || 'builtin',
              customProxyUrl: config.proxyMode === 'custom' ? config.customProxyUrl?.trim() : undefined,
              customHeaders: config.proxyMode === 'custom' ? config.customHeaders : undefined,
            });
            setUrl(config.url || '');
            setUsername(config.username || '');
            setPassword(config.password || '');
            setSyncPath(config.syncPath || '');
            setProxyMode(config.proxyMode || 'builtin');
            setCustomProxyUrl(config.customProxyUrl || '');
            if (config.customHeaders && Object.keys(config.customHeaders).length > 0) {
              setCustomHeadersText(
                Object.entries(config.customHeaders)
                  .map(([k, v]) => `${k}: ${v}`)
                  .join('\n')
              );
            }
            const hasCustomAdvanced =
              config.proxyMode === 'custom' ||
              Boolean(config.customProxyUrl) ||
              Boolean(config.customHeaders && Object.keys(config.customHeaders).length > 0) ||
              Boolean(config.syncPath && config.syncPath !== 'hamsterstash');
            setIsAdvancedOpen(hasCustomAdvanced);
          } else {
            setSavedConfig(null);
          }
          if (lastSync) {
            setLastSyncAt(lastSync);
          }
          setAutoSyncDaily(autoDaily);
          setSyncAttachments(syncAtt);
          const nextEncEnabled = Boolean(encEnabled);
          const nextEncPass = encPass || '';
          setEncryptionEnabled(nextEncEnabled);
          setEncryptionPassphrase(nextEncPass);
          latestEncryptionRef.current = { enabled: nextEncEnabled, passphrase: nextEncPass };
          const pending = syncService.getPendingReview?.();
          if (pending?.plan) {
            setReviewPlan(pending.plan);
            setIsReviewModalOpen(true);
          }
          setIsConfigLoaded(true);
        }
      );
    return () => {
      mounted = false;
      if (passphraseSaveTimerRef.current !== null) {
        window.clearTimeout(passphraseSaveTimerRef.current);
        passphraseSaveTimerRef.current = null;
        const { enabled, passphrase } = latestEncryptionRef.current;
        void syncService.setEncryptionConfig(enabled, passphrase.trim());
      }
    };
  }, []);

  useEffect(() => {
    if (!isConfigLoaded) return;
    const frameId = requestAnimationFrame(() => {
      setCanAnimateSwitches(true);
    });
    return () => cancelAnimationFrame(frameId);
  }, [isConfigLoaded]);

  const formatSyncTime = (iso?: string | null) => {
    if (!iso) return '从未同步';
    return formatMonthDayTime(iso) || iso;
  };

  const currentConfig: WebDavConfig = {
    url: url.trim(),
    username: username.trim(),
    password: password.trim(),
    syncPath: syncPath.trim() || undefined,
    proxyMode,
    customProxyUrl: proxyMode === 'custom' ? customProxyUrl.trim() : undefined,
    customHeaders: proxyMode === 'custom' ? parseHeaders(customHeadersText) : undefined,
  };

  const handleToggleAutoSync = async () => {
    const next = !autoSyncDaily;
    if (next && (!currentConfig.url || !currentConfig.username || !currentConfig.password)) {
      toast.warning('请先填写并保存 WebDAV 配置后再开启自动同步');
      setIsOpen(true);
      return;
    }
    setAutoSyncDaily(next);
    try {
      await syncService.setAutoSyncDaily(next);
    } catch {
      setAutoSyncDaily(!next);
      toast.error('保存自动同步设置失败');
    }
  };

  const handleToggleSyncAttachments = async () => {
    const next = !syncAttachments;
    if (next && (!currentConfig.url || !currentConfig.username || !currentConfig.password)) {
      toast.warning('请先填写并保存 WebDAV 配置后再开启附件备份');
      setIsOpen(true);
      return;
    }
    setSyncAttachments(next);
    try {
      await syncService.setSyncAttachments(next);
    } catch {
      setSyncAttachments(!next);
      toast.error('保存附件备份设置失败');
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

  const handleTogglePasskey = async () => {
    if (isUpdatingPasskey) return;
    setIsUpdatingPasskey(true);
    try {
      if (!passkeyEnabled) {
        const registered = await registerSystemKeyGate();
        if (!registered) {
          toast.warning('系统身份验证未通过');
          return;
        }
        setPasskeyEnabled(true);
        setShowPassword(false);
        setShowPassphrase(false);
        setIsSecretsUnlocked(false);
        return;
      }

      if (!(await ensureSecretsUnlocked())) {
        return;
      }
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
      if (passphraseSaveTimerRef.current !== null) {
        window.clearTimeout(passphraseSaveTimerRef.current);
        passphraseSaveTimerRef.current = null;
      }
      await syncService.clearStoredSecrets();
      await resetSystemKeyGate();
      setPassword('');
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

  const handleTogglePasswordReveal = async () => {
    if (!showPassword && !(await ensureSecretsUnlocked())) {
      return;
    }
    setShowPassword((prev) => !prev);
  };

  const handleTogglePassphraseReveal = async () => {
    if (!showPassphrase && !(await ensureSecretsUnlocked())) {
      return;
    }
    setShowPassphrase((prev) => !prev);
  };

  const persistEncryptionConfig = async (enabled: boolean, passphrase: string) => {
    try {
      await syncService.setEncryptionConfig(enabled, passphrase.trim());
    } catch {
      toast.error('保存加密设置失败');
    }
  };

  const handleToggleEncryption = async () => {
    const next = !encryptionEnabled;
    setEncryptionEnabled(next);
    latestEncryptionRef.current = { enabled: next, passphrase: encryptionPassphrase };
    if (passphraseSaveTimerRef.current !== null) {
      window.clearTimeout(passphraseSaveTimerRef.current);
      passphraseSaveTimerRef.current = null;
    }
    try {
      await syncService.setEncryptionConfig(next, encryptionPassphrase.trim());
    } catch {
      setEncryptionEnabled(!next);
      latestEncryptionRef.current = { enabled: !next, passphrase: encryptionPassphrase };
      toast.error('保存加密设置失败');
    }
  };

  const handleSave = async () => {
    if (!currentConfig.url || !currentConfig.username || !currentConfig.password) {
      toast.error('请填写完整的 WebDAV 地址、账号与密码');
      return;
    }
    if (PLACEHOLDER_URL_PATTERN.test(currentConfig.url)) {
      toast.error('请先将服务器地址中的占位符替换为真实地址');
      return;
    }
    if (encryptionEnabled && !encryptionPassphrase.trim()) {
      toast.error('请设置端到端加密口令');
      passphraseInputRef.current?.focus();
      return;
    }

    if (passphraseSaveTimerRef.current !== null) {
      window.clearTimeout(passphraseSaveTimerRef.current);
      passphraseSaveTimerRef.current = null;
    }
    setIsSaving(true);
    try {
      await syncService.saveWebDavConfig(currentConfig, {
        autoSyncDaily,
        syncAttachments,
        encryptionEnabled,
        encryptionPassphrase: encryptionPassphrase.trim(),
      });
      setSavedConfig({ ...currentConfig });
      toast.success('WebDAV 配置已保存');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存配置失败');
    } finally {
      setIsSaving(false);
    }
  };

  const handleTest = async () => {
    if (!currentConfig.url || !currentConfig.username || !currentConfig.password) {
      toast.error('请先填写服务器地址、账号和密码');
      return;
    }
    if (PLACEHOLDER_URL_PATTERN.test(currentConfig.url)) {
      toast.error('请先将服务器地址中的占位符替换为真实地址');
      return;
    }

    setIsTesting(true);
    setTestStatus('idle');
    try {
      const ok = await webdavClient.testConnection(currentConfig);
      if (ok) {
        setTestStatus('ok');
        toast.success('WebDAV 连接成功');
      } else {
        setTestStatus('error');
        toast.error('WebDAV 连接失败，请检查配置与网络');
      }
    } catch (err) {
      setTestStatus('error');
      toast.error(err instanceof Error ? err.message : '连接失败，请检查配置与网络');
    } finally {
      setIsTesting(false);
    }
  };

  const reloadAllStoresAfterSync = async () => {
    await reloadAllDomainStores({ includeSettings: true, syncPlugins: true });
  };

  const refreshRollbackSnapshots = async () => {
    const list = await syncService.listRollbackSnapshots?.();
    if (Array.isArray(list)) {
      setRollbackSnapshots(list);
    }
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
      await syncService.restoreRollbackSnapshot(snapshot.id);
      await reloadAllStoresAfterSync();
      toast.success('已回滚至同步前数据');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '回滚失败');
    } finally {
      setRestoringSnapshotId(null);
    }
  };

  const handleSync = async () => {
    if (!currentConfig.url || !currentConfig.username || !currentConfig.password) {
      toast.error('请先配置 WebDAV 服务器信息');
      setIsOpen(true);
      return;
    }
    if (PLACEHOLDER_URL_PATTERN.test(currentConfig.url)) {
      toast.error('请先将服务器地址中的占位符替换为真实地址');
      setIsOpen(true);
      return;
    }
    if (encryptionEnabled && !encryptionPassphrase.trim()) {
      toast.error('请先设置端到端加密口令');
      passphraseInputRef.current?.focus();
      return;
    }

    if (passphraseSaveTimerRef.current !== null) {
      window.clearTimeout(passphraseSaveTimerRef.current);
      passphraseSaveTimerRef.current = null;
    }
    setIsSyncing(true);
    try {
      await syncService.saveWebDavConfig(currentConfig, {
        autoSyncDaily,
        syncAttachments,
        encryptionEnabled,
        encryptionPassphrase: encryptionPassphrase.trim(),
      });
      setSavedConfig({ ...currentConfig });
      const prep = await syncService.prepareWebDavSync(currentConfig, {
        syncAttachments,
        encryptionEnabled,
        encryptionPassphrase: encryptionPassphrase.trim(),
      });

      if (prep.status === 'needs_review' && prep.plan) {
        setReviewPlan(prep.plan);
        setIsReviewModalOpen(true);
        return;
      }

      if (prep.stats && (prep.stats.addedLocal + prep.stats.updatedLocal + prep.stats.deletedLocal) > 0) {
        await reloadAllStoresAfterSync();
        await refreshRollbackSnapshots();
      }

      const now = new Date().toISOString();
      setLastSyncAt(now);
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
      const res = await syncService.commitWebDavSync(reviewPlan, resolutions, currentConfig, {
        syncAttachments,
      });
      setIsReviewModalOpen(false);
      setReviewPlan(null);
      if (res.changedLocal) {
        await reloadAllStoresAfterSync();
        await refreshRollbackSnapshots();
      }
      setLastSyncAt(new Date().toISOString());
      toast.success(res.message);
    } catch (err) {
      if (!syncService.getPendingReview?.()) {
        setIsReviewModalOpen(false);
        setReviewPlan(null);
      }
      toast.error(err instanceof Error ? err.message : '确认同步失败');
    }
  };

  const isConfigured = Boolean(
    savedConfig?.url && savedConfig?.username && savedConfig?.password
  );
  const hasDraftInput = Boolean(url.trim() || username.trim() || password.trim());
  const isDirty = isConfigured
    ? !areConfigsEqual(savedConfig, currentConfig)
    : hasDraftInput;
  const pendingReviewCount = reviewPlan
    ? reviewPlan.conflictItems.length + reviewPlan.incomingItems.length
    : 0;
  const hasEncryptionPassphrase = Boolean(encryptionPassphrase.trim());
  const syncStatusText = isConfigured ? formatSyncTime(lastSyncAt) : '未配置';
  const showPasskeyRevealLock = passkeyEnabled && !isSecretsUnlocked;

  let primaryHeaderAction: React.ReactNode;
  if (pendingReviewCount > 0) {
    primaryHeaderAction = (
      <PaperButton
        variant="accent"
        size="xs"
        onClick={() => setIsReviewModalOpen(true)}
      >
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
      <PaperButton
        variant="secondary"
        size="xs"
        onClick={() => setIsOpen(true)}
      >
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
                  <LockSimple
                    className="size-3 shrink-0 text-(--color-income)"
                    aria-label="已开启端到端加密"
                  />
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
                {syncStatusText}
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
          <div className="mt-3 space-y-2.5 border-t border-dashed border-(--rule-hairline)/60 pt-3.5">
            <div className="space-y-1.5">
              <label className="px-0.5 text-[11px] font-medium text-(--ink-tertiary)">服务器地址</label>
              <div className="flex flex-wrap gap-1 pb-0.5">
                {WEBDAV_PRESETS.map((preset) => {
                  const isSelected = Boolean(url.trim()) && preset.match(url);
                  return (
                    <PaperChip
                      key={preset.name}
                      type="button"
                      size="xs"
                      selected={isSelected}
                      onClick={() => {
                        setUrl(preset.url);
                        setProxyMode(preset.proxyMode);
                        setTestStatus('idle');
                        if (!syncPath.trim()) {
                          setSyncPath(preset.syncPath);
                        }
                      }}
                    >
                      {preset.name}
                    </PaperChip>
                  );
                })}
              </div>
              <PaperInput
                placeholder="https://dav.jianguoyun.com/dav/"
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value);
                  setTestStatus('idle');
                }}
                className="h-9 text-xs"
              />
            </div>

            {proxyMode === 'direct' && url.includes('jianguoyun.com') && (
              <div className="rounded-(--radius-sm) border border-dashed border-(--color-expense)/40 bg-(--color-expense-bg)/40 p-2 text-[11px] leading-relaxed text-(--color-expense)">
                坚果云未配置浏览器 CORS 跨域头，在「直连模式」下会被浏览器拦截。建议切换为「内置代理」或使用自建代理。
              </div>
            )}

            <div className="space-y-1">
              <label
                htmlFor={usernameInputId}
                className="px-0.5 text-[11px] font-medium text-(--ink-tertiary)"
              >
                账号
              </label>
              <PaperInput
                id={usernameInputId}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                data-1p-ignore="true"
                data-lpignore="true"
                placeholder="账号 / 邮箱"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="h-9 text-xs"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor={passwordInputId}
                className="px-0.5 text-[11px] font-medium text-(--ink-tertiary)"
              >
                密码
              </label>
              <PaperInput
                id={passwordInputId}
                type={showPassword ? 'text' : 'password'}
                autoComplete="one-time-code"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                data-1p-ignore="true"
                data-lpignore="true"
                placeholder="密码"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-9 text-xs"
                rightIcon={
                  <div className="-mr-1 flex items-center gap-0.5">
                    {showPasskeyRevealLock && !showPassword && (
                      <LockSimple className="size-3 text-(--ink-faint)" aria-hidden="true" />
                    )}
                    <PaperIconButton
                      type="button"
                      icon={showPassword ? EyeSlash : Eye}
                      size="sm"
                      variant="ghost"
                      onClick={handleTogglePasswordReveal}
                      title={showPassword ? '隐藏密码' : '显示密码'}
                      aria-label={showPassword ? '隐藏密码' : '显示密码'}
                      aria-pressed={showPassword}
                      className="size-5.5"
                    />
                  </div>
                }
              />
            </div>

            <div className="rounded-(--radius-sm) border border-(--rule-hairline) bg-(--paper-sunken)/30">
              <PaperButton
                type="button"
                variant="ghost"
                size="xs"
                fullWidth
                onClick={() => setIsAdvancedOpen((prev) => !prev)}
                aria-expanded={isAdvancedOpen}
                className="h-auto justify-between border-0 px-2.5 py-2 text-left text-[11px] font-medium text-(--ink-secondary) hover:bg-transparent hover:text-(--ink-primary)"
              >
                <span>高级选项（中转代理、目录）</span>
                <ChevronDown
                  className={cn(
                    'size-3.5 text-(--ink-tertiary) transition-transform duration-200',
                    isAdvancedOpen && 'rotate-180'
                  )}
                />
              </PaperButton>

              {isAdvancedOpen && (
                <div className="space-y-2.5 border-t border-dashed border-(--rule-hairline) p-2.5">
                  <div className="space-y-1">
                    <label className="px-0.5 text-[11px] font-medium text-(--ink-tertiary)">网络中转模式</label>
                    <SegToggle
                      size="sm"
                      value={proxyMode}
                      onChange={(val) => setProxyMode(val as WebDavProxyMode)}
                      options={[
                        { value: 'builtin', label: '内置代理' },
                        { value: 'direct', label: '直连模式' },
                        { value: 'custom', label: '自建代理' },
                      ]}
                    />
                  </div>

                  {proxyMode === 'custom' && (
                    <div className="space-y-2">
                      <div className="space-y-1">
                        <label className="px-0.5 text-[11px] font-medium text-(--ink-tertiary)">自建代理接口地址</label>
                        <PaperInput
                          placeholder="https://dav.naera.dev/ 或 https://my-proxy.workers.dev/"
                          value={customProxyUrl}
                          onChange={(e) => setCustomProxyUrl(e.target.value)}
                          className="h-9 text-xs"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="px-0.5 text-[11px] font-medium text-(--ink-tertiary)">自定义请求头</label>
                        <textarea
                          rows={2}
                          placeholder="CF-Access-Client-Id: xxx&#10;CF-Access-Client-Secret: yyy"
                          value={customHeadersText}
                          onChange={(e) => setCustomHeadersText(e.target.value)}
                          className="w-full resize-y rounded-(--input-radius) border border-(--rule-hairline) bg-(--paper-sunken) p-2 font-mono text-xs text-(--ink-primary) transition-all outline-none placeholder:text-(--ink-faint) focus:border-(--border-strong)"
                        />
                      </div>
                    </div>
                  )}

                  <div className="space-y-1">
                    <label className="px-0.5 text-[11px] font-medium text-(--ink-tertiary)">同步目录</label>
                    <PaperInput
                      placeholder="默认为 /hamsterstash"
                      value={syncPath}
                      onChange={(e) => setSyncPath(e.target.value)}
                      className="h-9 text-xs"
                    />
                  </div>

                  <div className="rounded-(--radius-sm) border border-dashed border-(--rule-hairline) bg-(--paper-sunken)/60 p-2.5 text-[11px] leading-relaxed text-(--ink-secondary)">
                    <div className="mb-1 font-semibold text-(--ink-primary)">数据安全与隐私</div>
                    {proxyMode === 'builtin' && (
                      <div>
                        请求经当前站点的 Cloudflare Pages 边缘函数透传，本站点不存储任何数据。
                      </div>
                    )}
                    {proxyMode === 'direct' && (
                      <div>
                        浏览器直接请求目标 WebDAV，数据不经过任何第三方；目标服务器需支持 CORS 跨域。
                      </div>
                    )}
                    {proxyMode === 'custom' && (
                      <div className="space-y-1.5">
                        <div>
                          请求将转发至你指定的私有反代网关，数据仅在私有节点流转；自建服务需返回允许跨域头与 WebDAV 动词。
                        </div>
                        <PaperButton
                          variant="ghost"
                          size="xs"
                          onClick={() => setGuideModal('worker')}
                          className="h-5 px-1.5 text-[10px] text-(--color-accent)"
                        >
                          查看 Cloudflare Worker 脚本参考
                        </PaperButton>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <div className="min-w-0 font-mono text-[11px]">
                {testStatus === 'ok' && <span className="text-(--color-income)">连接正常</span>}
                {testStatus === 'error' && <span className="text-(--color-expense)">连接失败</span>}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <PaperButton
                  variant="ghost"
                  size="sm"
                  onClick={handleTest}
                  disabled={isTesting || isSyncing}
                  leftIcon={<PlugZap className="size-3.5" />}
                >
                  {isTesting ? '测试中...' : '测试连接'}
                </PaperButton>

                <PaperButton
                  variant="primary"
                  size="sm"
                  onClick={handleSave}
                  disabled={isSaving || isSyncing}
                  leftIcon={<Check className="size-3.5" />}
                >
                  {isSaving ? '保存中...' : '保存配置'}
                </PaperButton>
              </div>
            </div>
          </div>
        )}

        {isConfigured && (
          <>
            <div className="mt-2.5 flex items-center justify-between pt-2.5 select-none rule-dashed-t">
              <span className="text-[13px] font-medium text-(--ink-primary)">每日自动同步</span>
              <PaperSwitch
                checked={autoSyncDaily}
                animate={canAnimateSwitches}
                onChange={handleToggleAutoSync}
                aria-label="每日自动同步"
              />
            </div>

            <div className="mt-2.5 flex items-center justify-between pt-2.5 select-none rule-dashed-t">
              <span className="text-[13px] font-medium text-(--ink-primary)">备份凭证附件</span>
              <PaperSwitch
                checked={syncAttachments}
                animate={canAnimateSwitches}
                onChange={handleToggleSyncAttachments}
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
                      latestEncryptionRef.current = {
                        enabled: encryptionEnabled,
                        passphrase: nextPassphrase,
                      };
                      if (passphraseSaveTimerRef.current !== null) {
                        window.clearTimeout(passphraseSaveTimerRef.current);
                      }
                      passphraseSaveTimerRef.current = window.setTimeout(() => {
                        passphraseSaveTimerRef.current = null;
                        void persistEncryptionConfig(encryptionEnabled, nextPassphrase);
                      }, 300);
                    }}
                    onBlur={() => {
                      if (passphraseSaveTimerRef.current !== null) {
                        window.clearTimeout(passphraseSaveTimerRef.current);
                        passphraseSaveTimerRef.current = null;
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
                          onClick={handleTogglePassphraseReveal}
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

        {rollbackSnapshots.length > 0 && (
          <div className="mt-2.5 pt-2.5 select-none rule-dashed-t">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <History className="size-3.5 text-(--ink-secondary)" />
                <span className="text-[13px] font-medium text-(--ink-primary)">同步前快照</span>
                <span className="font-mono text-[10px] text-(--ink-tertiary)">
                  {rollbackSnapshots.length}
                </span>
              </div>
              <PaperButton
                variant="ghost"
                size="xs"
                onClick={() => setIsRollbackOpen((prev) => !prev)}
                className="h-6 px-2 text-[11px] text-(--ink-secondary)"
              >
                {isRollbackOpen ? '收起' : '查看'}
              </PaperButton>
            </div>

            {isRollbackOpen && (
              <div className="mt-2 space-y-1.5">
                {rollbackSnapshots.map((snap) => (
                  <div
                    key={snap.id}
                    className="flex items-center justify-between gap-2 rounded-(--radius-sm) border border-(--rule-hairline) bg-(--paper-sunken)/50 px-2.5 py-2"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-[11px] font-medium text-(--ink-primary)">
                        {formatSyncTime(snap.createdAt)}
                      </div>
                      <div className="font-mono text-[10px] text-(--ink-tertiary)">
                        {snap.transactionCount} 笔流水 · {snap.accountCount} 个账户
                      </div>
                    </div>
                    <PaperButton
                      variant="secondary"
                      size="xs"
                      onClick={() => handleRestoreSnapshot(snap)}
                      disabled={Boolean(restoringSnapshotId) || isSyncing}
                    >
                      {restoringSnapshotId === snap.id ? '恢复中' : '回滚'}
                    </PaperButton>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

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

      <PaperModal
        isOpen={Boolean(guideModal)}
        onClose={() => setGuideModal(null)}
        title={guideModal === 'worker' ? 'Cloudflare Worker 脚本参考' : '异地离线解密说明'}
      >
        <div className="space-y-3 p-4 text-xs leading-relaxed text-(--ink-secondary)">
          {guideModal === 'worker' ? (
            <pre className="max-h-72 overflow-auto rounded-(--radius-sm) border border-(--rule-hairline) bg-(--paper-sunken) p-3 font-mono text-[10px] leading-relaxed text-(--ink-primary) select-all">
              {WORKER_SCRIPT_SNIPPET}
            </pre>
          ) : (
            <>
              <p>
                数据通过 AES-256-GCM 加密后上传，同步时会自动在网盘根目录附带 decrypt.html。在其他设备下载整个备份文件夹后，离线双击打开 decrypt.html 并输入口令即可还原明文 JSON 与附件。
              </p>
              <p className="font-medium text-(--color-expense)">
                口令遗忘将无法恢复云端加密数据。
              </p>
              <a
                href="/decrypt.html"
                download="decrypt.html"
                className="inline-flex items-center gap-1.5 rounded-(--btn-radius) border border-(--rule-hairline) bg-(--paper-sunken) px-3 py-1.5 font-medium text-(--color-accent)"
              >
                <Download className="size-3.5" />
                下载 decrypt.html
              </a>
            </>
          )}
        </div>
      </PaperModal>

      <SyncReviewModal
        isOpen={Boolean(reviewPlan) && isReviewModalOpen}
        plan={reviewPlan}
        onClose={() => setIsReviewModalOpen(false)}
        onConfirm={handleConfirmReview}
      />
    </div>
  );
};
