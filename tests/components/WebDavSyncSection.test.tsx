import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { WebDavSyncSection } from '../../src/components/settings/WebDavSyncSection';
import { core } from '../../src/core';
import * as credentialVault from '../../src/utils/credentialVault';
import { confirmAction } from '../../src/stores/useConfirmStore';

vi.mock('../../src/utils/credentialVault', () => ({
  isPlatformAuthenticatorSupported: vi.fn().mockResolvedValue(true),
  registerSystemKeyGate: vi.fn().mockResolvedValue(true),
  disableSystemKeyGate: vi.fn().mockResolvedValue(undefined),
  verifySystemKeyGate: vi.fn().mockResolvedValue(true),
  hasRegisteredSystemKey: vi.fn().mockResolvedValue(false),
  resetSystemKeyGate: vi.fn().mockResolvedValue(undefined),
  wrapLocalSecret: vi.fn(async (s: string) => s),
  unwrapLocalSecret: vi.fn(async (s: string) => s),
}));

vi.mock('../../src/stores/useConfirmStore', () => ({
  confirmAction: vi.fn().mockResolvedValue(true),
}));

vi.mock('../../src/stores/appCoordinator', () => ({
  reloadAllDomainStores: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../src/stores/useToastStore', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  },
}));

const syncService = core.syncService;

describe('WebDavSyncSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(syncService, 'getWebDavConfig');
    vi.spyOn(syncService, 'saveWebDavConfig').mockResolvedValue(undefined);
    vi.spyOn(syncService, 'setEncryptionConfig').mockResolvedValue(undefined);
    vi.spyOn(syncService, 'clearStoredSecrets').mockResolvedValue(undefined);
    vi.spyOn(syncService, 'prepareWebDavSync');
    vi.spyOn(syncService, 'commitWebDavSync');
    vi.spyOn(syncService, 'getPendingReview');
    vi.spyOn(syncService, 'clearPendingReview');
    vi.spyOn(syncService, 'listRollbackSnapshots').mockResolvedValue([]);
    vi.spyOn(syncService, 'restoreRollbackSnapshot').mockResolvedValue({
      restoredAt: '2026-11-30T10:00:00.000Z',
      transactionCount: 12,
    });
    vi.mocked(credentialVault.isPlatformAuthenticatorSupported).mockResolvedValue(true);
    vi.mocked(credentialVault.registerSystemKeyGate).mockResolvedValue(true);
    vi.mocked(credentialVault.disableSystemKeyGate).mockResolvedValue(undefined);
    vi.mocked(credentialVault.hasRegisteredSystemKey).mockResolvedValue(false);
    vi.mocked(credentialVault.verifySystemKeyGate).mockResolvedValue(true);
    vi.mocked(syncService.listRollbackSnapshots).mockResolvedValue([]);
    vi.mocked(syncService.getWebDavConfig).mockResolvedValue({
      config: {
        url: 'https://dav.jianguoyun.com/dav/',
        username: 'test@example.com',
        password: 'secret-token-password',
        syncPath: 'hamsterstash',
        proxyMode: 'builtin',
      },
      lastSyncAt: undefined,
      autoSyncDaily: false,
      syncAttachments: false,
      uploadedAttachmentIds: [],
      encryptionEnabled: false,
      encryptionPassphrase: '',
      uploadedDecryptHtml: false,
    });
  });

  it('toggles password visibility directly without passkey prompt when passkey is disabled', async () => {
    render(<WebDavSyncSection />);

    const expandBtn = screen.getByRole('button', { name: '展开配置' });
    fireEvent.click(expandBtn);

    const passwordInput = await screen.findByPlaceholderText('密码');
    expect(passwordInput).toHaveAttribute('type', 'password');

    const toggleEyeBtn = screen.getByRole('button', { name: '显示密码' });
    expect(toggleEyeBtn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggleEyeBtn);

    const hideEyeBtn = await screen.findByRole('button', { name: '隐藏密码' });
    expect(hideEyeBtn).toHaveAttribute('aria-pressed', 'true');
    expect(passwordInput).toHaveAttribute('type', 'text');
    expect(credentialVault.verifySystemKeyGate).not.toHaveBeenCalled();

    fireEvent.click(hideEyeBtn);
    expect(passwordInput).toHaveAttribute('type', 'password');
    expect(screen.getByRole('button', { name: '显示密码' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('renders username and password fields in separate stacked rows with accessible labels', async () => {
    render(<WebDavSyncSection />);

    fireEvent.click(screen.getByRole('button', { name: '展开配置' }));

    const usernameInput = await screen.findByLabelText('账号');
    const passwordInput = screen.getByLabelText('密码');

    expect(usernameInput).toHaveValue('test@example.com');
    expect(passwordInput).toHaveValue('secret-token-password');
    expect(usernameInput).toHaveAttribute('autocorrect', 'off');
    expect(usernameInput).toHaveAttribute('autocapitalize', 'none');
    expect(usernameInput).toHaveAttribute('spellcheck', 'false');
    expect(passwordInput).toHaveAttribute('autocorrect', 'off');
    expect(passwordInput).toHaveAttribute('autocapitalize', 'none');
    expect(passwordInput).toHaveAttribute('spellcheck', 'false');

    expect(usernameInput.closest('.grid-cols-2')).toBeNull();
    expect(passwordInput.closest('.grid-cols-2')).toBeNull();
  });

  it('hides passkey switch when platform authenticator is unsupported', async () => {
    vi.mocked(credentialVault.isPlatformAuthenticatorSupported).mockResolvedValueOnce(false);
    render(<WebDavSyncSection />);

    await screen.findByRole('switch', { name: '端到端加密' });
    expect(screen.queryByRole('switch', { name: '查看密码需系统验证' })).not.toBeInTheDocument();
  });

  it('registers passkey when manually toggling the passkey switch on and reveals reset button', async () => {
    render(<WebDavSyncSection />);

    const passkeySwitch = await screen.findByRole('switch', { name: '查看密码需系统验证' });
    expect(passkeySwitch).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByRole('button', { name: '重置' })).not.toBeInTheDocument();

    fireEvent.click(passkeySwitch);

    await vi.waitFor(() => {
      expect(credentialVault.registerSystemKeyGate).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByRole('button', { name: '重置' })).toBeInTheDocument();
    expect(passkeySwitch).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(passkeySwitch);

    await vi.waitFor(() => {
      expect(credentialVault.verifySystemKeyGate).toHaveBeenCalledTimes(1);
      expect(credentialVault.disableSystemKeyGate).toHaveBeenCalledTimes(1);
    });
    expect(passkeySwitch).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByRole('button', { name: '重置' })).not.toBeInTheDocument();
  });

  it('blocks revealing password when passkey is enabled and verification fails', async () => {
    vi.mocked(credentialVault.hasRegisteredSystemKey).mockResolvedValueOnce(true);
    vi.mocked(credentialVault.verifySystemKeyGate).mockResolvedValueOnce(false);
    render(<WebDavSyncSection />);

    await screen.findByRole('button', { name: '重置' });
    fireEvent.click(screen.getByRole('button', { name: '展开配置' }));
    const passwordInput = await screen.findByPlaceholderText('密码');
    fireEvent.click(screen.getByRole('button', { name: '显示密码' }));

    await vi.waitFor(() => {
      expect(credentialVault.verifySystemKeyGate).toHaveBeenCalledTimes(1);
    });
    expect(passwordInput).toHaveAttribute('type', 'password');
  });

  it('shows reset button when passkey is enabled and clears secrets on confirm', async () => {
    vi.mocked(credentialVault.hasRegisteredSystemKey).mockResolvedValueOnce(true);
    render(<WebDavSyncSection />);

    const resetButton = await screen.findByRole('button', { name: '重置' });
    fireEvent.click(screen.getByRole('button', { name: '展开配置' }));
    const passwordInput = await screen.findByPlaceholderText('密码');
    expect(passwordInput).toHaveValue('secret-token-password');

    fireEvent.click(resetButton);

    await vi.waitFor(() => {
      expect(confirmAction).toHaveBeenCalled();
      expect(syncService.clearStoredSecrets).toHaveBeenCalledTimes(1);
      expect(credentialVault.resetSystemKeyGate).toHaveBeenCalledTimes(1);
    });
    expect(passwordInput).toHaveValue('');
    expect(screen.queryByRole('button', { name: '重置' })).not.toBeInTheDocument();
  });

  it('shares passkey verification across password and passphrase reveals within one mount', async () => {
    vi.mocked(credentialVault.hasRegisteredSystemKey).mockResolvedValue(true);
    const first = render(<WebDavSyncSection />);

    await screen.findByRole('button', { name: '重置' });
    fireEvent.click(screen.getByRole('button', { name: '展开配置' }));
    const passwordInput = await screen.findByPlaceholderText('密码');
    fireEvent.click(screen.getByRole('button', { name: '显示密码' }));

    expect(await screen.findByRole('button', { name: '隐藏密码' })).toBeInTheDocument();
    expect(passwordInput).toHaveAttribute('type', 'text');

    const encSwitch = screen.getByRole('switch', { name: '端到端加密' });
    fireEvent.click(encSwitch);
    const passphraseInput = await screen.findByPlaceholderText('设置同步加密口令');
    fireEvent.click(screen.getByRole('button', { name: '显示加密口令' }));

    expect(await screen.findByRole('button', { name: '隐藏加密口令' })).toBeInTheDocument();
    expect(passphraseInput).toHaveAttribute('type', 'text');
    expect(credentialVault.verifySystemKeyGate).toHaveBeenCalledTimes(1);

    first.unmount();
    render(<WebDavSyncSection />);
    await screen.findByRole('button', { name: '重置' });
    fireEvent.click(screen.getByRole('button', { name: '展开配置' }));
    await screen.findByPlaceholderText('密码');
    fireEvent.click(screen.getByRole('button', { name: '显示密码' }));

    expect(await screen.findByRole('button', { name: '隐藏密码' })).toBeInTheDocument();
    expect(credentialVault.verifySystemKeyGate).toHaveBeenCalledTimes(2);
  });

  it('persists encryption toggle and passphrase changes immediately and on blur', async () => {
    render(<WebDavSyncSection />);

    const encSwitch = await screen.findByRole('switch', { name: '端到端加密' });
    fireEvent.click(encSwitch);

    expect(syncService.setEncryptionConfig).toHaveBeenCalledWith(true, '');

    const passphraseInput = await screen.findByPlaceholderText('设置同步加密口令');
    fireEvent.change(passphraseInput, { target: { value: 'my-secret-passphrase' } });
    fireEvent.blur(passphraseInput);

    expect(syncService.setEncryptionConfig).toHaveBeenCalledWith(true, 'my-secret-passphrase');
  });

  it('shows passphrase input and decrypt.html guide when encryption is enabled', async () => {
    render(<WebDavSyncSection />);

    const encSwitch = await screen.findByRole('switch', { name: '端到端加密' });
    fireEvent.click(encSwitch);

    expect(await screen.findByPlaceholderText('设置同步加密口令')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /下载 decrypt\.html/ })).toHaveAttribute(
      'href',
      '/decrypt.html'
    );
  });

  it('fills preset url and selects proxy mode when preset chip is clicked', async () => {
    render(<WebDavSyncSection />);

    const expandBtn = screen.getByRole('button', { name: '展开配置' });
    fireEvent.click(expandBtn);

    const alistChip = await screen.findByRole('button', { name: 'Alist' });
    fireEvent.click(alistChip);

    const urlInput = screen.getByPlaceholderText('https://dav.jianguoyun.com/dav/');
    expect(urlInput).toHaveValue('http://localhost:5244/dav/');
  });

  it('allows multiline custom headers input when custom proxy mode is active', async () => {
    render(<WebDavSyncSection />);

    const expandBtn = screen.getByRole('button', { name: '展开配置' });
    fireEvent.click(expandBtn);

    await screen.findByDisplayValue('https://dav.jianguoyun.com/dav/');

    fireEvent.click(screen.getByRole('button', { name: /高级选项/ }));

    const customProxyOption = screen.getByText('自建代理');
    fireEvent.click(customProxyOption);

    const textarea = screen.getByPlaceholderText(/CF-Access-Client-Id: xxx/);
    expect(textarea.tagName).toBe('TEXTAREA');

    fireEvent.change(textarea, {
      target: { value: 'CF-Access-Client-Id: key1\nCF-Access-Client-Secret: secret2' },
    });

    const saveBtn = screen.getByRole('button', { name: '保存配置' });
    fireEvent.click(saveBtn);

    expect(syncService.saveWebDavConfig).toHaveBeenCalledWith(
      expect.objectContaining({
        proxyMode: 'custom',
        customHeaders: {
          'CF-Access-Client-Id': 'key1',
          'CF-Access-Client-Secret': 'secret2',
        },
      }),
      expect.any(Object)
    );
  });

  it('lists pre-sync rollback snapshots and restores after confirmation', async () => {
    vi.mocked(syncService.listRollbackSnapshots).mockResolvedValue([
      {
        id: 'snap_1',
        createdAt: '2026-11-30T10:00:00.000Z',
        transactionCount: 12,
        accountCount: 3,
      },
    ]);

    render(<WebDavSyncSection />);

    expect(await screen.findByText('同步前快照')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '查看' }));

    expect(await screen.findByText('12 笔流水')).toBeInTheDocument();
    expect(screen.getByText('3 个账户')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '回滚' }));

    await vi.waitFor(() => {
      expect(confirmAction).toHaveBeenCalledWith(
        expect.objectContaining({
          title: '回滚至同步前快照',
          isDestructive: true,
        })
      );
      expect(syncService.restoreRollbackSnapshot).toHaveBeenCalledWith('snap_1');
    });
  });

  it('shows 去配置 button when WebDAV is not configured and opens config panel on click', async () => {
    vi.mocked(syncService.getWebDavConfig).mockResolvedValueOnce({
      config: null,
      lastSyncAt: undefined,
      autoSyncDaily: false,
      syncAttachments: false,
      uploadedAttachmentIds: [],
      encryptionEnabled: false,
      encryptionPassphrase: '',
      uploadedDecryptHtml: false,
    });

    render(<WebDavSyncSection />);

    const setupBtn = await screen.findByRole('button', { name: '去配置' });
    expect(screen.getByText('未配置')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '立即同步' })).not.toBeInTheDocument();

    fireEvent.click(setupBtn);
    expect(await screen.findByPlaceholderText('https://dav.jianguoyun.com/dav/')).toBeInTheDocument();
  });
});
