export const PBKDF2_ITERATIONS = 310_000;
export const KEY_CHECK_PLAINTEXT = 'hamsterstash-v1';

export interface EncryptedEnvelope {
  v: 1;
  iv: string;
  ct: string;
}

export interface SyncEncryptionMeta {
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  alg: 'AES-256-GCM';
  keyCheck: EncryptedEnvelope;
}

function getSubtleCrypto(): SubtleCrypto {
  if (typeof globalThis.crypto === 'undefined' || !globalThis.crypto.subtle) {
    throw new Error('当前环境不支持 Web Crypto 加密接口，请在 HTTPS 或 localhost 下使用');
  }
  return globalThis.crypto.subtle;
}

export function toBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export function isEncryptedEnvelope(value: unknown): value is EncryptedEnvelope {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  return (
    obj.v === 1 &&
    typeof obj.iv === 'string' &&
    obj.iv.length > 0 &&
    typeof obj.ct === 'string' &&
    obj.ct.length > 0
  );
}

export function isValidSyncEncryptionMeta(value: unknown): value is SyncEncryptionMeta {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const obj = value as Record<string, unknown>;
  return (
    obj.kdf === 'PBKDF2-SHA256' &&
    typeof obj.iterations === 'number' &&
    obj.iterations >= 100_000 &&
    typeof obj.salt === 'string' &&
    obj.salt.length > 0 &&
    obj.alg === 'AES-256-GCM' &&
    isEncryptedEnvelope(obj.keyCheck)
  );
}

export async function deriveSyncKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number = PBKDF2_ITERATIONS
): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  const encoder = new TextEncoder();
  const baseKey = await subtle.importKey(
    'raw',
    toArrayBuffer(encoder.encode(passphrase)),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function encryptTextWithKey(
  plaintext: string,
  key: CryptoKey
): Promise<EncryptedEnvelope> {
  const subtle = getSubtleCrypto();
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plaintext);
  const cipherBuffer = await subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(encoded)
  );
  return {
    v: 1,
    iv: toBase64(iv),
    ct: toBase64(new Uint8Array(cipherBuffer)),
  };
}

export async function decryptEnvelopeWithKey(
  envelope: EncryptedEnvelope,
  key: CryptoKey
): Promise<string> {
  const subtle = getSubtleCrypto();
  const iv = fromBase64(envelope.iv);
  const ct = fromBase64(envelope.ct);
  const plainBuffer = await subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(ct)
  );
  return new TextDecoder().decode(plainBuffer);
}

export async function createSyncEncryptionMeta(passphrase: string): Promise<{
  encryption: SyncEncryptionMeta;
  key: CryptoKey;
}> {
  if (!passphrase) {
    throw new Error('请先设置云端加密口令');
  }
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveSyncKey(passphrase, salt, PBKDF2_ITERATIONS);
  const keyCheck = await encryptTextWithKey(KEY_CHECK_PLAINTEXT, key);
  return {
    encryption: {
      kdf: 'PBKDF2-SHA256',
      iterations: PBKDF2_ITERATIONS,
      salt: toBase64(salt),
      alg: 'AES-256-GCM',
      keyCheck,
    },
    key,
  };
}

export async function verifyAndDeriveSyncKey(
  passphrase: string,
  encryption: SyncEncryptionMeta
): Promise<CryptoKey> {
  if (!passphrase) {
    throw new Error('云端备份已加密，请先填写同步口令');
  }
  const salt = fromBase64(encryption.salt);
  const key = await deriveSyncKey(passphrase, salt, encryption.iterations);
  try {
    const check = await decryptEnvelopeWithKey(encryption.keyCheck, key);
    if (check !== KEY_CHECK_PLAINTEXT) {
      throw new Error('同步口令错误，无法解密云端备份');
    }
  } catch {
    throw new Error('同步口令错误，无法解密云端备份');
  }
  return key;
}
