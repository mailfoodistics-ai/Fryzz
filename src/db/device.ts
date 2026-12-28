import * as SecureStore from 'expo-secure-store';

/**
 * The id of this phone.
 *
 * The app keeps no database file, so the id lives in the phone's secure store
 * next to the Supabase session. Each launch reuses the same id, so the cloud
 * sees one device and not a new one every time the app opens.
 */
const KEY = 'fryz_device_id';

export async function loadDeviceId(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(KEY);
  } catch {
    return null;
  }
}

export async function saveDeviceId(id: string): Promise<void> {
  try {
    await SecureStore.setItemAsync(KEY, id);
  } catch {
    // A phone without secure storage keeps its id for this open only.
  }
}
