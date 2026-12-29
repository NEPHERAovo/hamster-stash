import type { AttachmentRecord, AttachmentStore } from '../../core/attachments/attachmentStore';
import type { StoredEntity } from '../../types/adapter';
import type { Transaction } from '../../types/transaction';
import { webdavClient, type WebDavConfig } from './webdavClient';
import {
  decryptEnvelopeWithKey,
  encryptTextWithKey,
  isEncryptedEnvelope,
  verifyAndDeriveSyncKey,
} from './syncCrypto';
import { isValidSyncManifest, SYNC_MANIFEST_FILE } from './syncShards';

export const SYNC_DECRYPT_TOOL_FILE = 'decrypt.html';

export async function ensureDecryptHtmlUploaded(
  config: WebDavConfig,
  alreadyUploaded: boolean
): Promise<boolean> {
  if (alreadyUploaded) return true;
  try {
    if (await webdavClient.fileExists(config, SYNC_DECRYPT_TOOL_FILE)) {
      return true;
    }
    if (typeof fetch !== 'function' || typeof window === 'undefined') {
      return false;
    }
    const resp = await fetch(`/${SYNC_DECRYPT_TOOL_FILE}`);
    if (!resp.ok) return false;
    const html = await resp.text();
    if (!html.includes('HamsterStash')) return false;
    await webdavClient.putFile(config, SYNC_DECRYPT_TOOL_FILE, html);
    return true;
  } catch {
    return false;
  }
}

export async function backupMissingAttachments(
  store: AttachmentStore | undefined,
  config: WebDavConfig,
  transactions: Transaction[],
  alreadyUploaded: string[],
  encryptKey: CryptoKey | null,
  forceReupload: boolean = false
): Promise<{ uploadedCount: number; nextUploadedIds: string[] }> {
  const uploadedSet = new Set(alreadyUploaded);
  if (!store) return { uploadedCount: 0, nextUploadedIds: Array.from(uploadedSet) };

  const referencedIds = new Set<string>();
  for (const tx of transactions) {
    if (tx.voucher?.attachmentId && !(tx as StoredEntity).deletedAt) {
      referencedIds.add(tx.voucher.attachmentId);
    }
  }

  let uploadedCount = 0;
  for (const attId of referencedIds) {
    if (!forceReupload && uploadedSet.has(attId)) continue;
    const local = await store.getAttachment(attId);
    if (!local?.dataUrl) continue;
    const remotePath = `attachments/${attId}.json`;
    if (forceReupload || !(await webdavClient.fileExists(config, remotePath))) {
      const rawJson = JSON.stringify({
        id: local.id,
        name: local.name,
        mimeType: local.mimeType,
        size: local.size,
        dataUrl: local.dataUrl,
      });
      const payload = encryptKey
        ? JSON.stringify(await encryptTextWithKey(rawJson, encryptKey))
        : rawJson;
      await webdavClient.putFile(config, remotePath, payload);
      uploadedCount++;
    }
    uploadedSet.add(attId);
  }

  return { uploadedCount, nextUploadedIds: Array.from(uploadedSet) };
}

export async function fetchAttachmentFromWebDav(params: {
  attachmentId: string;
  config: WebDavConfig | null;
  store: AttachmentStore | undefined;
  encryptionEnabled: boolean;
  encryptionPassphrase: string;
}): Promise<string | null> {
  const { attachmentId, config, store, encryptionEnabled, encryptionPassphrase } = params;
  if (!config?.url || !config.username || !config.password || !store) return null;

  try {
    const content = await webdavClient.fetchFile(config, `attachments/${attachmentId}.json`);
    if (!content) return null;
    let parsedUnknown: unknown = JSON.parse(content);
    if (isEncryptedEnvelope(parsedUnknown)) {
      if (!encryptionEnabled || !encryptionPassphrase) return null;
      const manifestRaw = await webdavClient.fetchFile(config, SYNC_MANIFEST_FILE);
      if (!manifestRaw) return null;
      const manifest: unknown = JSON.parse(manifestRaw);
      if (!isValidSyncManifest(manifest) || !manifest.encryption) return null;
      const key = await verifyAndDeriveSyncKey(encryptionPassphrase, manifest.encryption);
      const plaintext = await decryptEnvelopeWithKey(parsedUnknown, key);
      parsedUnknown = JSON.parse(plaintext);
    }
    const parsed = parsedUnknown as Partial<AttachmentRecord>;
    if (!parsed.dataUrl) return null;
    await store.saveAttachment({
      id: attachmentId,
      name: parsed.name || attachmentId,
      mimeType: parsed.mimeType || 'image/jpeg',
      size: parsed.size || '',
      dataUrl: parsed.dataUrl,
    });
    return parsed.dataUrl;
  } catch {
    return null;
  }
}
