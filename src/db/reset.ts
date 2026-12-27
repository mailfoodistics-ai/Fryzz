import { all, nowIso, run, transaction } from './client';
import { getBusiness, getSetting, setSetting } from '@/data/settings';

/**
 * A one-time clear of the shop data, for the move from testing to real use.
 * Sales, stock, menu, staff and reports go. The login, the shop details, the
 * printer and the cloud link stay, so the app opens ready to use.
 */
const RESET_FLAG = 'data_reset_v1';

/** Rows that must stay, so the phone still opens and stays signed in. */
const KEEP_TABLES = new Set(['businesses', 'business_settings', 'users', 'roles', 'permissions', 'devices']);

/** Settings that belong to this phone or to the account, not to a sale. */
const KEEP_SETTINGS = [
  'sync',
  'printer',
  'supabase_business_id',
  'auth_session',
  'device_id',
  'device_slot',
  'theme',
];

/** True when this update already cleared the phone. */
export async function localDataWasReset(): Promise<boolean> {
  return !!(await getSetting<string | null>(RESET_FLAG, null));
}

/**
 * Marks the one-time clear as done, even when the phone has no shop row yet.
 * A cloud or file restore replaces business_settings, so it calls this again;
 * otherwise the next app open would clear the restored cart.
 */
export async function markDataResetDone(): Promise<void> {
  const now = nowIso();
  await run(
    `INSERT INTO business_settings (business_id, key, value, updated_at) VALUES ('', ?, ?, ?)
     ON CONFLICT(business_id, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    [RESET_FLAG, JSON.stringify(now), now],
  );
}

/** Clears every table that holds shop data. Runs once, on this phone. */
export async function resetLocalDataOnce(): Promise<boolean> {
  if (await localDataWasReset()) return false;

  // A fresh install has no shop yet, so there is nothing to clear. Mark the
  // clear as done without needing a business row. Without this, a reinstall
  // stopped at the start screen with "Business not configured".
  const business = await getBusiness();
  if (!business) {
    await markDataResetDone();
    return false;
  }

  const tables = await all<{ name: string }>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
  );
  await transaction(async () => {
    for (const table of tables) {
      if (KEEP_TABLES.has(table.name)) continue;
      await run(`DELETE FROM "${table.name}"`);
    }
    const keep = KEEP_SETTINGS.map((key) => `'${key}'`).join(', ');
    await run(`DELETE FROM business_settings WHERE key NOT IN (${keep})`);
  });
  await setSetting(RESET_FLAG, nowIso());
  return true;
}

/**
 * Removes the old backups from the cloud, so no phone pulls the test sales back
 * after the clear. Only the mirror is cleared. The shop account and the login
 * stay. A network problem is ignored, because the local clear already worked.
 */
export async function clearCloudSnapshots(): Promise<void> {
  try {
    const { isSupabaseConfigured, supabase } = await import('@/lib/supabase');
    if (!isSupabaseConfigured()) return;
    const session = await supabase.auth.getSession();
    if (!session.data.session) return;
    let businessId = await getSetting<string | null>('supabase_business_id', null);
    if (!businessId) {
      const { data } = await supabase.from('cloud_business_members').select('business_id').limit(1);
      businessId = ((data ?? [])[0] as { business_id?: string } | undefined)?.business_id ?? null;
    }
    if (!businessId) return;
    const { data: runs } = await supabase.from('cloud_snapshot_runs').select('id').eq('business_id', businessId);
    for (const item of (runs ?? []) as { id: string }[]) {
      await supabase.from('cloud_snapshot_chunks').delete().eq('run_id', item.id);
    }
  } catch (error) {
    console.warn('Cloud clear skipped:', error instanceof Error ? error.message : error);
  }
}
