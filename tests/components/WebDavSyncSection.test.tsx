import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import { WebDavSyncSection } from '../../src/components/settings/WebDavSyncSection';
import { syncService } from '../../src/domain/sync/syncService';
import * as credentialVault from '../../src/utils/credentialVault';
import { confirmAction } from '../../src/stores/useConfirmStore';

vi.mock('../../src/utils/credentialVault', () => ({
  verifySystemKeyGate: vi.fn().mockResolvedValue(true),
  hasRegisteredSystemKey: vi.fn().mockResolvedValue(false),
  resetSystemKeyGate: vi.fn().mockResolvedValue(undefined),
  wrapLocalSecret: vi.fn(async (s: string) => s),
  unwrapLocalSecret: vi.fn(async (s: string) => s),
}));

vi.mock('../../src/stores/useConfirmStore', () => ({
  confirmAction: vi.fn().mockResolvedValue(true),
}));

vi.mock('../../src/domain/sync/syncService', () => ({
  syncService: {
    getWebDavConfig: vi.fn(),
    saveWebDavConfig: vi.fn().mockResolvedValue(undefined),
    setEncryptionConfig: vi.fn().mockResolvedValue(undefined),
    clearStoredSecrets: vi.fn().mockResolvedValue(undefined),
    testConnection: vi.fn(),
    sync: vi.fn(),
    prepareWebDavSync: vi.fn(),
    commitWebDavSync: vi.fn(),
    getPendingReview: vi.fn(),
    clearPendingReview: vi.fn(),
  },
}));

vi.mock('../../src/stores/useAccountStore', () => ({
  useAccountStore: () => ({ loadAccounts: vi.fn() }),
}));
vi.mock('../../src/stores/useCategoryStore', () => ({
  useCategoryStore: () => ({ loadCategories: vi.fn() }),
}));
vi.mock('../../src/stores/useLedgerStore', () => ({
  useLedgerStore: () => ({ loadMonth: vi.fn(), loadTransactions: vi.fn() }),
}));
vi.mock('../../src/stores/useThemeStore', () => ({
  useThemeStore: () => ({ loadThemeFromDB: vi.fn() }),
}));
vi.mock('../../src/stores/useToastStore', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
  },
}));

describe('WebDavSyncSection', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(credentialVault.verifySystemKeyGate).mockResolvedValue(true);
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

  it('toggles password visibility when clicking eye button', async () => {
    render(<WebDavSyncSection />);

    const expandBtn = screen.getByRole('button', { name: '展开配置' });
    fireEvent.click(expandBtn);

    const passwordInput = await screen.findByPlaceholderText('密码');
    expect(passwordInput).toHaveAttribute('type', 'password');

    const toggleEyeBtn = screen.getByRole('button', { name: '显示密码' });
    fireEvent.click(toggleEyeBtn);

    expect(await screen.findByRole('button', { name: '隐藏密码' })).toBeInTheDocument();
    expect(passwordInput).toHaveAttribute('type', 'text');

    fireEvent.click(screen.getByRole('button', { name: '隐藏密码' }));
    expect(passwordInput).toHaveAttribute('type', 'password');
  });

  it('blocks revealing password when system biometric verification fails', async () => {
    vi.mocked(credentialVault.verifySystemKeyGate).mockResolvedValueOnce(false);
    render(<WebDavSyncSection />);

    fireEvent.click(screen.getByRole('button', { name: '展开配置' }));
    const passwordInput = await screen.findByPlaceholderText('密码');
    fireEvent.click(screen.getByRole('button', { name: '显示密码' }));

    await screen.findByPlaceholderText('密码');
    expect(credentialVault.verifySystemKeyGate).toHaveBeenCalledTimes(1);
    expect(passwordInput).toHaveAttribute('type', 'password');
    expect(screen.queryByRole('button', { name: '重置 Passkey' })).not.toBeInTheDocument();
  });

  it('shows reset passkey button when passkey is registered and clears secrets on confirm', async () => {
    vi.mocked(credentialVault.hasRegisteredSystemKey).mockResolvedValueOnce(true);
    render(<WebDavSyncSection />);

    const resetButton = await screen.findByRole('button', { name: '重置 Passkey' });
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
    expect(screen.queryByRole('button', { name: '重置 Passkey' })).not.toBeInTheDocument();
  });

  it('shares passkey verification across password and passphrase reveals within one mount', async () => {
    const first = render(<WebDavSyncSection />);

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
});
