import { openDB, type IDBPDatabase } from 'idb';
import { getActiveVaultDbName } from '../core/db/schema';
import {
  decryptEnvelopeWithKey,
  encryptTextWithKey,
  isEncryptedEnvelope,
} from '../domain/sync/syncCrypto';

const VAULT_STORE = 'keys';
const MASTER_KEY_ID = 'local_wrap_key';
const WEBAUTHN_CRED_ID = 'webauthn_cred_id';
const WRAPPED_PREFIX = 'enc:v1:';

interface VaultRecord {
  id: string;
  key?: CryptoKey;
  rawId?: ArrayBuffer;
}

let vaultDbName: string | null = null;
let vaultDbPromise: Promise<IDBPDatabase> | null = null;
let pendingWrapKeyPromise: Promise<CryptoKey> | null = null;

function canUseVault(): boolean {
  return (
    typeof indexedDB !== 'undefined' &&
    typeof globalThis.crypto !== 'undefined' &&
    Boolean(globalThis.crypto.subtle)
  );
}

async function getVaultDb(): Promise<IDBPDatabase> {
  const activeDbName = getActiveVaultDbName();
  if (vaultDbName !== activeDbName) {
    vaultDbName = activeDbName;
    vaultDbPromise = null;
    pendingWrapKeyPromise = null;
  }
  if (!vaultDbPromise) {
    const opening = openDB(activeDbName, 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(VAULT_STORE)) {
          db.createObjectStore(VAULT_STORE, { keyPath: 'id' });
        }
      },
    }).catch((err: unknown) => {
      if (vaultDbPromise === opening) {
        vaultDbPromise = null;
      }
      throw err;
    });
    vaultDbPromise = opening;
  }
  return vaultDbPromise;
}

async function getOrCreateWrapKey(): Promise<CryptoKey> {
  const activeDbName = getActiveVaultDbName();
  if (vaultDbName !== activeDbName) {
    pendingWrapKeyPromise = null;
  }
  if (!pendingWrapKeyPromise) {
    const task = (async () => {
      const db = await getVaultDb();
      const existing = (await db.get(VAULT_STORE, MASTER_KEY_ID)) as VaultRecord | undefined;
      if (existing?.key) return existing.key;

      const key = await globalThis.crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
      );
      await db.put(VAULT_STORE, { id: MASTER_KEY_ID, key });
      return key;
    })().finally(() => {
      if (pendingWrapKeyPromise === task) {
        pendingWrapKeyPromise = null;
      }
    });
    pendingWrapKeyPromise = task;
  }
  return pendingWrapKeyPromise;
}

export async function wrapLocalSecret(plaintext: string): Promise<string> {
  if (!plaintext || !canUseVault()) return plaintext;
  if (plaintext.startsWith(WRAPPED_PREFIX)) return plaintext;
  try {
    const key = await getOrCreateWrapKey();
    const envelope = await encryptTextWithKey(plaintext, key);
    return `${WRAPPED_PREFIX}${JSON.stringify(envelope)}`;
  } catch {
    return plaintext;
  }
}

export async function unwrapLocalSecret(stored: string): Promise<string> {
  if (!stored || !stored.startsWith(WRAPPED_PREFIX)) return stored;
  if (!canUseVault()) return '';
  try {
    const raw = stored.slice(WRAPPED_PREFIX.length);
    const parsed: unknown = JSON.parse(raw);
    if (!isEncryptedEnvelope(parsed)) return '';
    const key = await getOrCreateWrapKey();
    return await decryptEnvelopeWithKey(parsed, key);
  } catch {
    return '';
  }
}

export async function isPlatformAuthenticatorSupported(): Promise<boolean> {
  if (
    typeof window === 'undefined' ||
    typeof PublicKeyCredential === 'undefined' ||
    typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable !== 'function'
  ) {
    return false;
  }
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

export async function registerSystemKeyGate(): Promise<boolean> {
  const supported = await isPlatformAuthenticatorSupported();
  if (!supported || typeof navigator === 'undefined' || !navigator.credentials) {
    return false;
  }

  try {
    const challenge = globalThis.crypto.getRandomValues(new Uint8Array(32));
    const userId = globalThis.crypto.getRandomValues(new Uint8Array(16));
    const cred = await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: { name: 'HamsterStash' },
        user: {
          id: userId,
          name: 'hamsterstash-local',
          displayName: 'HamsterStash',
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'discouraged',
        },
        timeout: 60_000,
      },
    });

    if (!cred || cred.type !== 'public-key') return false;
    const pkCred = cred as PublicKeyCredential;
    if (canUseVault()) {
      const db = await getVaultDb();
      await db.put(VAULT_STORE, { id: WEBAUTHN_CRED_ID, rawId: pkCred.rawId });
    }
    return true;
  } catch {
    return false;
  }
}

export async function hasRegisteredSystemKey(): Promise<boolean> {
  if (!canUseVault()) return false;
  try {
    const db = await getVaultDb();
    const rec = (await db.get(VAULT_STORE, WEBAUTHN_CRED_ID)) as VaultRecord | undefined;
    return Boolean(rec?.rawId);
  } catch {
    return false;
  }
}

export async function disableSystemKeyGate(): Promise<void> {
  if (!canUseVault()) return;
  const db = await getVaultDb();
  await db.delete(VAULT_STORE, WEBAUTHN_CRED_ID);
}

export async function resetSystemKeyGate(): Promise<void> {
  if (!canUseVault()) return;
  const db = await getVaultDb();
  await db.delete(VAULT_STORE, WEBAUTHN_CRED_ID);
  await db.delete(VAULT_STORE, MASTER_KEY_ID);
}

export async function verifySystemKeyGate(): Promise<boolean> {
  const supported = await isPlatformAuthenticatorSupported();
  if (!supported || typeof navigator === 'undefined' || !navigator.credentials) {
    return false;
  }

  try {
    let rawId: ArrayBuffer | undefined;
    if (canUseVault()) {
      const db = await getVaultDb();
      const rec = (await db.get(VAULT_STORE, WEBAUTHN_CRED_ID)) as VaultRecord | undefined;
      rawId = rec?.rawId;
    }

    if (!rawId) {
      return false;
    }

    const challenge = globalThis.crypto.getRandomValues(new Uint8Array(32));
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge,
        allowCredentials: [{ id: rawId, type: 'public-key' }],
        userVerification: 'required',
        timeout: 60_000,
      },
    });
    return Boolean(assertion);
  } catch {
    return false;
  }
}
