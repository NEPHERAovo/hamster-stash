import React from 'react';
import {
  CaretDownIcon as ChevronDown,
  CheckIcon as Check,
  PlugsConnectedIcon as PlugZap,
  EyeIcon as Eye,
  EyeSlashIcon as EyeSlash,
  LockSimpleIcon as LockSimple,
} from '@phosphor-icons/react';
import type { WebDavProxyMode } from '../../../domain/sync/webdavClient';
import { PaperButton } from '../../ui/PaperButton';
import { PaperChip } from '../../ui/PaperChip';
import { PaperIconButton } from '../../ui/PaperIconButton';
import { PaperInput } from '../../ui/PaperInput';
import { SegToggle } from '../../ui/SegToggle';
import { cn } from '../../../utils/cn';
import { WEBDAV_PRESETS, type WebDavDraft } from './webdavHelpers';

export interface WebDavConfigFormProps {
  usernameInputId: string;
  passwordInputId: string;
  draft: WebDavDraft;
  showPassword: boolean;
  showPasskeyRevealLock: boolean;
  isAdvancedOpen: boolean;
  testStatus: 'idle' | 'ok' | 'error';
  isTesting: boolean;
  isSaving: boolean;
  isSyncing: boolean;
  onPatchDraft: (patch: Partial<WebDavDraft>, resetTestStatus?: boolean) => void;
  onTogglePasswordReveal: () => void;
  onToggleAdvanced: () => void;
  onOpenWorkerGuide: () => void;
  onTest: () => void;
  onSave: () => void;
}

const PROXY_PRIVACY_NOTES: Record<'builtin' | 'direct', string> = {
  builtin: '请求经当前站点的 Cloudflare Pages 边缘函数透传，本站点不存储任何数据。',
  direct: '浏览器直接请求目标 WebDAV，数据不经过任何第三方；目标服务器需支持 CORS 跨域。',
};

export const WebDavConfigForm: React.FC<WebDavConfigFormProps> = ({
  usernameInputId,
  passwordInputId,
  draft,
  showPassword,
  showPasskeyRevealLock,
  isAdvancedOpen,
  testStatus,
  isTesting,
  isSaving,
  isSyncing,
  onPatchDraft,
  onTogglePasswordReveal,
  onToggleAdvanced,
  onOpenWorkerGuide,
  onTest,
  onSave,
}) => (
  <div className="mt-3 space-y-2.5 border-t border-dashed border-(--rule-hairline)/60 pt-3.5">
    <div className="space-y-1.5">
      <label className="px-0.5 text-[11px] font-medium text-(--ink-tertiary)">服务器地址</label>
      <div className="flex flex-wrap gap-1 pb-0.5">
        {WEBDAV_PRESETS.map((preset) => (
          <PaperChip
            key={preset.name}
            type="button"
            size="xs"
            selected={Boolean(draft.url.trim()) && preset.match(draft.url)}
            onClick={() =>
              onPatchDraft(
                {
                  url: preset.url,
                  proxyMode: preset.proxyMode,
                  ...(draft.syncPath.trim() ? {} : { syncPath: preset.syncPath }),
                },
                true
              )
            }
          >
            {preset.name}
          </PaperChip>
        ))}
      </div>
      <PaperInput
        placeholder="https://dav.jianguoyun.com/dav/"
        value={draft.url}
        onChange={(e) => onPatchDraft({ url: e.target.value }, true)}
        className="h-9 text-xs"
      />
    </div>

    {draft.proxyMode === 'direct' && draft.url.includes('jianguoyun.com') && (
      <div className="rounded-(--radius-sm) border border-dashed border-(--color-expense)/40 bg-(--color-expense-bg)/40 p-2 text-[11px] leading-relaxed text-(--color-expense)">
        坚果云未配置浏览器 CORS 跨域头，在「直连模式」下会被浏览器拦截。建议切换为「内置代理」或使用自建代理。
      </div>
    )}

    <div className="space-y-1">
      <label htmlFor={usernameInputId} className="px-0.5 text-[11px] font-medium text-(--ink-tertiary)">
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
        value={draft.username}
        onChange={(e) => onPatchDraft({ username: e.target.value })}
        className="h-9 text-xs"
      />
    </div>

    <div className="space-y-1">
      <label htmlFor={passwordInputId} className="px-0.5 text-[11px] font-medium text-(--ink-tertiary)">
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
        value={draft.password}
        onChange={(e) => onPatchDraft({ password: e.target.value })}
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
              onClick={onTogglePasswordReveal}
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
        onClick={onToggleAdvanced}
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
              value={draft.proxyMode}
              onChange={(val) => onPatchDraft({ proxyMode: val as WebDavProxyMode })}
              options={[
                { value: 'builtin', label: '内置代理' },
                { value: 'direct', label: '直连模式' },
                { value: 'custom', label: '自建代理' },
              ]}
            />
          </div>

          {draft.proxyMode === 'custom' && (
            <div className="space-y-2">
              <div className="space-y-1">
                <label className="px-0.5 text-[11px] font-medium text-(--ink-tertiary)">自建代理接口地址</label>
                <PaperInput
                  placeholder="https://dav.naera.dev/ 或 https://my-proxy.workers.dev/"
                  value={draft.customProxyUrl}
                  onChange={(e) => onPatchDraft({ customProxyUrl: e.target.value })}
                  className="h-9 text-xs"
                />
              </div>

              <div className="space-y-1">
                <label className="px-0.5 text-[11px] font-medium text-(--ink-tertiary)">自定义请求头</label>
                <textarea
                  rows={2}
                  placeholder="CF-Access-Client-Id: xxx&#10;CF-Access-Client-Secret: yyy"
                  value={draft.customHeadersText}
                  onChange={(e) => onPatchDraft({ customHeadersText: e.target.value })}
                  className="w-full resize-y rounded-(--input-radius) border border-(--rule-hairline) bg-(--paper-sunken) p-2 font-mono text-xs text-(--ink-primary) transition-all outline-none placeholder:text-(--ink-faint) focus:border-(--border-strong)"
                />
              </div>
            </div>
          )}

          <div className="space-y-1">
            <label className="px-0.5 text-[11px] font-medium text-(--ink-tertiary)">同步目录</label>
            <PaperInput
              placeholder="默认为 /hamsterstash"
              value={draft.syncPath}
              onChange={(e) => onPatchDraft({ syncPath: e.target.value })}
              className="h-9 text-xs"
            />
          </div>

          <div className="rounded-(--radius-sm) border border-dashed border-(--rule-hairline) bg-(--paper-sunken)/60 p-2.5 text-[11px] leading-relaxed text-(--ink-secondary)">
            <div className="mb-1 font-semibold text-(--ink-primary)">数据安全与隐私</div>
            {draft.proxyMode === 'custom' ? (
              <div className="space-y-1.5">
                <div>
                  请求将转发至你指定的私有反代网关，数据仅在私有节点流转；自建服务需返回允许跨域头与 WebDAV 动词。
                </div>
                <PaperButton variant="secondary" size="xs" onClick={onOpenWorkerGuide}>
                  查看 Cloudflare Worker 脚本参考
                </PaperButton>
              </div>
            ) : (
              <div>{PROXY_PRIVACY_NOTES[draft.proxyMode]}</div>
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
          onClick={onTest}
          disabled={isTesting || isSyncing}
          leftIcon={<PlugZap className="size-3.5" />}
        >
          {isTesting ? '测试中...' : '测试连接'}
        </PaperButton>

        <PaperButton
          variant="primary"
          size="sm"
          onClick={onSave}
          disabled={isSaving || isSyncing}
          leftIcon={<Check className="size-3.5" />}
        >
          {isSaving ? '保存中...' : '保存配置'}
        </PaperButton>
      </div>
    </div>
  </div>
);
