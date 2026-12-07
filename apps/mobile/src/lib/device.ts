import * as Crypto from 'expo-crypto';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { getSecret, setSecret } from './secureStorage';

const KEY = 'finchhr.device_id';
let cached: string | null = null;

/**
 * A random ID created on first launch and kept in the Keychain/Keystore with
 * "this device only" access, so it never moves to another phone via backup.
 * The server binds each staff member to one of these.
 */
export async function getDeviceId(): Promise<string> {
  if (cached) return cached;
  const existing = await getSecret(KEY);
  if (existing) {
    cached = existing;
    return existing;
  }
  const id = `fhr-${Crypto.randomUUID()}`;
  await setSecret(KEY, id);
  cached = id;
  return id;
}

export async function getDeviceInfo() {
  return {
    id: await getDeviceId(),
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    model: Device.modelName ?? undefined,
    os_version: Device.osVersion ?? undefined,
    app_version: Constants.expoConfig?.version ?? undefined,
  } as const;
}
