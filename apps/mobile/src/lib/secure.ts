import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

/**
 * Keychain / Keystore storage for device keys and the paired vault.
 * SecureStore values are capped around 2 KB, so larger values are chunked.
 *
 * Web is a development preview only: there is no secure enclave, so values
 * fall back to localStorage. Don't pair a real desktop from a shared browser.
 */
const CHUNK = 1800;
const web = Platform.OS === 'web';
const opts: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const safeKey = (k: string) => k.replace(/[^A-Za-z0-9._-]/g, '_');

async function rawGet(k: string): Promise<string | null> {
  if (web) return globalThis.localStorage?.getItem(k) ?? null;
  return SecureStore.getItemAsync(safeKey(k), opts);
}
async function rawSet(k: string, v: string): Promise<void> {
  if (web) return void globalThis.localStorage?.setItem(k, v);
  await SecureStore.setItemAsync(safeKey(k), v, opts);
}
async function rawDel(k: string): Promise<void> {
  if (web) return void globalThis.localStorage?.removeItem(k);
  await SecureStore.deleteItemAsync(safeKey(k), opts);
}

export const secure = {
  async get(key: string): Promise<string | null> {
    const head = await rawGet(key);
    if (head === null || !head.startsWith('chunks:')) return head;
    const n = Number(head.slice(7));
    const parts: string[] = [];
    for (let i = 0; i < n; i++) {
      const p = await rawGet(`${key}.${i}`);
      if (p === null) return null;
      parts.push(p);
    }
    return parts.join('');
  },
  async set(key: string, value: string): Promise<void> {
    await secure.remove(key);
    if (value.length <= CHUNK) return rawSet(key, value);
    const n = Math.ceil(value.length / CHUNK);
    for (let i = 0; i < n; i++) await rawSet(`${key}.${i}`, value.slice(i * CHUNK, (i + 1) * CHUNK));
    await rawSet(key, `chunks:${n}`);
  },
  async remove(key: string): Promise<void> {
    const head = await rawGet(key);
    if (head?.startsWith('chunks:')) for (let i = 0; i < Number(head.slice(7)); i++) await rawDel(`${key}.${i}`);
    await rawDel(key);
  },
  isHardwareBacked: !web,
};

/** Adapter for supabase-js auth persistence. */
export const supabaseStorage = {
  getItem: (k: string) => secure.get(`sb.${k}`),
  setItem: (k: string, v: string) => secure.set(`sb.${k}`, v),
  removeItem: (k: string) => secure.remove(`sb.${k}`),
};
