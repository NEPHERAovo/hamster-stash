import { describe, it, expect } from 'vitest';
import {
  createSyncEncryptionMeta,
  decryptEnvelopeWithKey,
  encryptTextWithKey,
  isEncryptedEnvelope,
  isValidSyncEncryptionMeta,
  verifyAndDeriveSyncKey,
} from '../../src/domain/sync/syncCrypto';
import { isValidSyncManifest, SYNC_MANIFEST_VERSION } from '../../src/domain/sync/syncShards';

describe('SyncCrypto Web Crypto E2EE', () => {
  it('encrypts and decrypts CJK JSON payloads with PBKDF2 + AES-256-GCM', async () => {
    const passphrase = 'correct-horse-battery-staple';
    const { encryption, key } = await createSyncEncryptionMeta(passphrase);

    expect(isValidSyncEncryptionMeta(encryption)).toBe(true);
    expect(
      isValidSyncManifest({
        version: SYNC_MANIFEST_VERSION,
        updatedAt: '2026-11-28T00:00:00.000Z',
        files: { 'settings.json': 'hash1' },
        encryption,
      })
    ).toBe(true);

    const payload = JSON.stringify({
      transactions: [{ id: 'tx_1', remark: '咖啡与三明治', amount: 3500 }],
    });
    const envelope = await encryptTextWithKey(payload, key);
    expect(isEncryptedEnvelope(envelope)).toBe(true);
    expect(envelope.ct).not.toContain('咖啡');

    const derivedKey = await verifyAndDeriveSyncKey(passphrase, encryption);
    const decrypted = await decryptEnvelopeWithKey(envelope, derivedKey);
    expect(decrypted).toBe(payload);
  });

  it('rejects wrong or empty passphrase during keyCheck verification', async () => {
    const { encryption } = await createSyncEncryptionMeta('my-secret-pass');
    await expect(verifyAndDeriveSyncKey('wrong-pass', encryption)).rejects.toThrow(
      /同步口令错误/
    );
    await expect(verifyAndDeriveSyncKey('', encryption)).rejects.toThrow(/同步口令/);
  });

  it('rejects invalid envelopes and encryption metadata', () => {
    expect(isEncryptedEnvelope(null)).toBe(false);
    expect(isEncryptedEnvelope({ v: 1, iv: '', ct: 'abc' })).toBe(false);
    expect(isValidSyncEncryptionMeta({ kdf: 'MD5', iterations: 100 })).toBe(false);
  });
});
