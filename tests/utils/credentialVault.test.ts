import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const openDbState = vi.hoisted(() => {
  const stores = new Map<string, Map<string, unknown>>();
  let failNextOpen = false;
  return {
    stores,
    get failNextOpen() {
      return failNextOpen;
    },
    set failNextOpen(v: boolean) {
      failNextOpen = v;
    },
    openDB: vi.fn(async (dbName: string) => {
      if (failNextOpen) {
        failNextOpen = false;
        throw new Error('transient openDB error');
      }
      if (!stores.has(dbName)) {
        stores.set(dbName, new Map());
      }
      const map = stores.get(dbName)!;
      return {
        get: async (_store: string, key: string) => map.get(key),
        put: async (_store: string, value: { id: string }) => {
          map.set(value.id, value);
        },
        delete: async (_store: string, key: string) => {
          map.delete(key);
        },
      };
    }),
  };
});

vi.mock('idb', () => ({
  openDB: openDbState.openDB,
}));

import {
  wrapLocalSecret,
  unwrapLocalSecret,
  verifySystemKeyGate,
  resetSystemKeyGate,
} from '../../src/utils/credentialVault';

describe('credentialVault', () => {
  const origIndexedDB = (globalThis as { indexedDB?: unknown }).indexedDB;

  beforeEach(async () => {
    openDbState.stores.clear();
    openDbState.failNextOpen = false;
    openDbState.openDB.mockClear();
    localStorage.clear();
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      writable: true,
      value: {},
    });
    await resetSystemKeyGate();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      writable: true,
      value: origIndexedDB,
    });
  });

  it('serializes concurrent wrapLocalSecret calls so only one master key is generated', async () => {
    const generateSpy = vi.spyOn(globalThis.crypto.subtle, 'generateKey');

    const [wrappedA, wrappedB] = await Promise.all([
      wrapLocalSecret('secret-password-alpha'),
      wrapLocalSecret('secret-passphrase-beta'),
    ]);

    expect(wrappedA.startsWith('enc:v1:')).toBe(true);
    expect(wrappedB.startsWith('enc:v1:')).toBe(true);
    expect(generateSpy).toHaveBeenCalledTimes(1);

    expect(await unwrapLocalSecret(wrappedA)).toBe('secret-password-alpha');
    expect(await unwrapLocalSecret(wrappedB)).toBe('secret-passphrase-beta');
  });

  it('recovers from a transient openDB failure and isolates sandbox vault DB', async () => {
    localStorage.setItem('hamsterstash_sandbox_mode', 'true');
    openDbState.failNextOpen = true;

    const fallbackPlain = await wrapLocalSecret('transient-secret');
    expect(fallbackPlain).toBe('transient-secret');

    const wrapped = await wrapLocalSecret('recovered-secret');
    expect(wrapped.startsWith('enc:v1:')).toBe(true);
    expect(await unwrapLocalSecret(wrapped)).toBe('recovered-secret');
    expect(openDbState.stores.has('hamsterstash_vault_sandbox')).toBe(true);
  });

  it('fails closed in verifySystemKeyGate when platform authenticator is unavailable', async () => {
    const orig = (globalThis as { PublicKeyCredential?: unknown }).PublicKeyCredential;
    Object.defineProperty(globalThis, 'PublicKeyCredential', {
      configurable: true,
      writable: true,
      value: undefined,
    });
    try {
      expect(await verifySystemKeyGate()).toBe(false);
    } finally {
      Object.defineProperty(globalThis, 'PublicKeyCredential', {
        configurable: true,
        writable: true,
        value: orig,
      });
    }
  });
});
