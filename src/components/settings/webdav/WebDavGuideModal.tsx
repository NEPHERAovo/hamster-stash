import React from 'react';
import { DownloadSimpleIcon as Download } from '@phosphor-icons/react';
import { PaperModal } from '../../ui/PaperModal';
import { WORKER_SCRIPT_SNIPPET } from './webdavHelpers';

export interface WebDavGuideModalProps {
  guideModal: null | 'worker' | 'decrypt';
  onClose: () => void;
}

export const WebDavGuideModal: React.FC<WebDavGuideModalProps> = ({
  guideModal,
  onClose,
}) => (
  <PaperModal
    isOpen={Boolean(guideModal)}
    onClose={onClose}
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
);
