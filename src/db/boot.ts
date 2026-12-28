import { getBusiness, getSetting, setSetting } from '@/data/settings';
import { first } from '@/db/client';
import { normalizeEmail, restoreSession, saveSession } from '@/data/auth';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { cloudRowsAvailable, restoreFromCloudRows } from '@/sync/cloudRows';
import { loadDeviceId, saveDeviceId } from './device';

/**
 * Opens the cart from the cloud.
 *
 * The phone keeps no database file, so every launch starts with an empty store.
 * This loads the whole workspace from `cloud_rows` into the store, puts the
 * signed-in account back, and gives this phone its own device row. The Supabase
 * session lives in the phone's secure storage, so the user stays signed in.
 */
export async function openShopFromCloud(): Promise<{ signedIn: boolean; business: boolean; error: string | null }> {
  if (!isSupabaseConfigured()) return { signedIn: false, business: false, error: null };

  let email: string | null = null;
  try {
    const { data } = await supabase.auth.getSession();
    email = data.session?.user?.email ? normalizeEmail(data.session.user.email) : null;
  } catch {
    return { signedIn: false, business: false, error: null };
  }
  if (!email) return { signedIn: false, business: false, error: null };

  let workspaceId = await getSetting<string | null>('supabase_business_id', null);
  if (!workspaceId) {
    const { data, error } = await supabase.from('cloud_business_members').select('business_id').limit(1);
    if (error) {
      return { signedIn: true, business: false, error: `Could not read the cloud workspace: ${error.message}` };
    }
    workspaceId = ((data ?? [])[0] as { business_id?: string } | undefined)?.business_id ?? null;
  }
  if (!workspaceId) return { signedIn: true, business: false, error: null };

  if (!(await cloudRowsAvailable())) {
    return { signedIn: true, business: false, error: 'The cloud table is not ready yet.' };
  }

  // The store is empty on every launch, so the whole workspace comes down.
  let error: string | null = null;
  try {
    await restoreFromCloudRows(workspaceId);
  } catch (problem) {
    // A workspace with no rows yet is not an error: the owner sets it up first.
    const message = problem instanceof Error ? problem.message : String(problem);
    if (!/no data yet/i.test(message)) error = message;
    await setSetting('supabase_business_id', workspaceId).catch(() => undefined);
  }

  await removeOldDatabaseFile();
  // Put the signed-in account back, so the app opens straight to the shop.
  await savePhoneIdentity(workspaceId);
  const savedUser = await first<{ id: string }>('SELECT id FROM users WHERE lower(email) = lower(?) LIMIT 1', [email]);
  if (savedUser) {
    const account = await restoreSession();
    if (account) await saveSession(account);
  }

  const business = await getBusiness();
  return { signedIn: true, business: !!business, error };
}

/**
 * The app used to keep a SQLite file. It has no database file now, so the old
 * file is removed once. The login lives in the phone's secure store, so it is
 * not touched.
 */
async function removeOldDatabaseFile(): Promise<void> {
  try {
    const FileSystem = await import('expo-file-system/legacy');
    const base = `${FileSystem.documentDirectory ?? ''}SQLite/`;
    for (const name of ['fryz.db', 'fryz.db-wal', 'fryz.db-shm']) {
      await FileSystem.deleteAsync(`${base}${name}`, { idempotent: true }).catch(() => undefined);
    }
  } catch {
    // No old file, or no file access. Nothing to clean.
  }
}

/** Keeps the workspace, the device row and the device id for this phone. */
async function savePhoneIdentity(workspaceId: string): Promise<void> {
  await setSetting('supabase_business_id', workspaceId).catch(() => undefined);
  try {
    const saved = await loadDeviceId();
    if (saved) await setSetting('device_id', saved);
    const business = await getBusiness();
    if (!business) return;
    if (!saved) {
      const { registerDevice } = await import('@/data/auth');
      const device = await registerDevice();
      await saveDeviceId(device.id);
    } else {
      const row = await first<{ id: string }>('SELECT id FROM devices WHERE id = ?', [saved]);
      if (!row) {
        const { registerDevice } = await import('@/data/auth');
        const device = await registerDevice();
        await saveDeviceId(device.id);
      }
    }
  } catch (problem) {
    console.warn('Device identity skipped:', problem instanceof Error ? problem.message : problem);
  }
}
