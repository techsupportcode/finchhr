import * as SecureStore from 'expo-secure-store';

// Supabase sessions can be larger than what Android's keystore accepts in one
// value, so values are split into chunks. Everything stays in the
// Keychain/Keystore, bound to this device (never restored to a new phone).
const CHUNK = 1800;
const options: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

const safeKey = (key: string) => key.replace(/[^A-Za-z0-9._-]/g, '_');

async function removeChunks(key: string, from = 0) {
  for (let i = from; ; i++) {
    const k = `${key}.${i}`;
    const existing = await SecureStore.getItemAsync(k, options);
    if (existing === null) break;
    await SecureStore.deleteItemAsync(k, options);
  }
}

export const secureStorage = {
  async getItem(rawKey: string): Promise<string | null> {
    const key = safeKey(rawKey);
    const count = await SecureStore.getItemAsync(`${key}.n`, options);
    if (count === null) return null;
    const parts: string[] = [];
    for (let i = 0; i < Number(count); i++) {
      const part = await SecureStore.getItemAsync(`${key}.${i}`, options);
      if (part === null) return null;
      parts.push(part);
    }
    return parts.join('');
  },
  async setItem(rawKey: string, value: string): Promise<void> {
    const key = safeKey(rawKey);
    const chunks = Math.max(1, Math.ceil(value.length / CHUNK));
    for (let i = 0; i < chunks; i++) {
      await SecureStore.setItemAsync(`${key}.${i}`, value.slice(i * CHUNK, (i + 1) * CHUNK), options);
    }
    await SecureStore.setItemAsync(`${key}.n`, String(chunks), options);
    await removeChunks(key, chunks);
  },
  async removeItem(rawKey: string): Promise<void> {
    const key = safeKey(rawKey);
    await SecureStore.deleteItemAsync(`${key}.n`, options);
    await removeChunks(key);
  },
};

export async function getSecret(key: string) {
  return SecureStore.getItemAsync(safeKey(key), options);
}

export async function setSecret(key: string, value: string) {
  return SecureStore.setItemAsync(safeKey(key), value, options);
}
