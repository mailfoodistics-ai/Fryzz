import { all, first, nowIso, run, transaction, withoutWriteSignal } from '@/db/client';
import { getSetting, setSetting } from '@/data/settings';
import { getDeviceId } from '@/data/auth';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { pingLiveChange } from './livePing';
import { applySharedRow } from './supabaseSnapshot';

/**
 * One shared cloud copy of the cart data.
 *
 * Every phone keeps its SQLite copy. When something changes, only the changed
 * rows go up to the cloud table. Every phone reads the changes through
 * Supabase Realtime, so the waiter and the kitchen see them in about a second.
 * Offline, the phone works on its own data and sends the changed rows when the
 * internet comes back.
 *
 * The old snapshot sync stays as a fallback until the SQL table exists.
 */

const LOCAL_ONLY = new Set([
  'sync_queue',
  'order_drafts',
  'print_jobs',
  'token_reservations',
  'forecasts',
  'sqlite_sequence',
]);

const PHONE_ONLY_SETTINGS = new Set([
  'sync',
  'supabase_business_id',
  'auth_session',
  'device_id',
  'device_slot',
  'update_checked_at',
  'update_last_release',
  'cloud_member_sync_result',
  'shared_pull_runs',
  'last_shared_pull_at',
  'cloud_row_hashes',
  'cloud_rows_pulled_at',
  'cloud_rows_checked_at',
]);

const HASH_KEY = 'cloud_row_hashes';
const PULLED_KEY = 'cloud_rows_pulled_at';
const CHECK_KEY = 'cloud_rows_checked_at';
const PAGE = 500;

type Hashes = Record<string, string>;
type CloudRow = { table_name: string; row_id: string; data: Record<string, unknown>; deleted: boolean; updated_at: string };

class CloudRowsMissing extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CloudRowsMissing';
  }
}

function quote(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

/**
 * The hash ignores values that differ per phone: the local shop id and the
 * invoice counter. Without this, two phones would send the same row forever.
 */
function hashOf(table: string, row: Record<string, unknown>): string {
  const copy: Record<string, unknown> = {};
  for (const key of Object.keys(row).sort()) {
    if (key === 'business_id') continue;
    if (table === 'gst_settings' && key === 'next_invoice_no') continue;
    copy[key] = row[key];
  }
  return fastHash(JSON.stringify(copy));
}

/** Small, fast hash. It only has to tell two local copies apart. */
function fastHash(text: string): string {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36) + '.' + text.length.toString(36);
}

let available: boolean | null = null;

/** True when the shared table exists and this phone may use it. */
export async function cloudRowsAvailable(): Promise<boolean> {
  if (!isSupabaseConfigured()) return false;
  if (available === true) return true;
  const checked = await getSetting<string | null>(CHECK_KEY, null);
  const recent = checked ? Date.now() - new Date(checked).getTime() < 60_000 : false;
  if (available === false && recent) return false;
  try {
    const { error } = await supabase.from('cloud_rows').select('business_id').limit(1);
    await setSetting(CHECK_KEY, nowIso());
    if (error) {
      available = false;
      return false;
    }
    available = true;
    return true;
  } catch {
    available = false;
    return false;
  }
}

async function workspaceId(): Promise<string> {
  const saved = await getSetting<string | null>('supabase_business_id', null);
  if (saved) return saved;
  const { data } = await supabase.from('cloud_business_members').select('business_id').limit(5);
  const id = ((data ?? [])[0] as { business_id?: string } | undefined)?.business_id;
  if (!id) throw new Error('The cloud workspace is not ready yet.');
  await setSetting('supabase_business_id', id);
  return id;
}

async function columnsOf(table: string): Promise<{ name: string; pk: number }[]> {
  return all<{ name: string; pk: number }>(`PRAGMA table_info(${quote(table)})`);
}

/** The key that names one row in the cloud table. */
function rowIdOf(table: string, row: Record<string, unknown>): string {
  if (table === 'business_settings') return String(row.key ?? '');
  if (table === 'gst_settings') return 'gst';
  if (table === 'businesses') return String(row.id ?? '');
  return String(row.id ?? '');
}

type LocalRow = { table: string; rowId: string; row: Record<string, unknown> };

/** Every local row that the phones must share, without phone-only settings. */
async function collectLocalRows(): Promise<LocalRow[]> {
  const tables = await all<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`,
  );
  const rows: LocalRow[] = [];
  for (const { name } of tables) {
    if (LOCAL_ONLY.has(name)) continue;
    const columns = await columnsOf(name);
    if (!columns.length) continue;
    const included = columns.map((column) => column.name).filter((column) => column !== 'sync_status' && column !== 'last_sync_at');
    if (!included.length) continue;
    const projection = included.map(quote).join(', ');
    const filter = name === 'business_settings' ? ` WHERE ${quote('key')} NOT IN (${[...PHONE_ONLY_SETTINGS].map((key) => `'${key}'`).join(', ')})` : '';
    const localRows = await all<Record<string, unknown>>(`SELECT ${projection} FROM ${quote(name)}${filter}`);
    for (const row of localRows) {
      const rowId = rowIdOf(name, row);
      if (!rowId) continue;
      rows.push({ table: name, rowId, row });
    }
  }
  return rows;
}

/** Sends only the rows that changed on this phone since the last send. */
export function pushCloudRows(): Promise<number> {
  // The sync writes are not local changes, so they must not ask for a sync.
  return withoutWriteSignal(pushCloudRowsOnce);
}

async function pushCloudRowsOnce(): Promise<number> {
  const businessId = await workspaceId();
  const local = await collectLocalRows();
  const hashes = await getSetting<Hashes>(HASH_KEY, {});
  const next: Hashes = { ...hashes };
  const present = new Set<string>();
  const batch: Record<string, unknown>[] = [];

  for (const item of local) {
    const key = `${item.table}|${item.rowId}`;
    present.add(key);
    const hash = hashOf(item.table, item.row);
    if (hashes[key] === hash) continue;
    // updated_at comes from the database trigger, not from this phone's clock.
    batch.push({
      business_id: businessId,
      table_name: item.table,
      row_id: item.rowId,
      data: item.row,
      deleted: false,
    });
    next[key] = hash;
  }

  for (const key of Object.keys(hashes)) {
    if (present.has(key)) continue;
    const split = key.indexOf('|');
    if (split < 0) continue;
    batch.push({
      business_id: businessId,
      table_name: key.slice(0, split),
      row_id: key.slice(split + 1),
      data: {},
      deleted: true,
    });
    delete next[key];
  }

  for (let index = 0; index < batch.length; index += 100) {
    const chunk = batch.slice(index, index + 100);
    const { error } = await supabase.from('cloud_rows').upsert(chunk, { onConflict: 'business_id,table_name,row_id' });
    if (error) throw new CloudRowsMissing(error.message);
  }

  await setSetting(HASH_KEY, next);
  // With nothing to send there is nothing to clear. Skipping this keeps a
  // quiet round short.
  if (batch.length) await acknowledgePush();
  return batch.length;
}

/** Local rows are now on the cloud, so the old queue and flags can clear. */
async function acknowledgePush(): Promise<void> {
  const deviceId = await getDeviceId();
  const tables = await all<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`);
  await transaction(async () => {
    await run('DELETE FROM sync_queue');
    for (const { name } of tables) {
      const columns = await columnsOf(name);
      if (!columns.some((column) => column.name === 'sync_status')) continue;
      await run(`UPDATE ${quote(name)} SET sync_status = 'synced' WHERE sync_status = 'pending'`);
    }
    await run('UPDATE devices SET last_sync_at = ? WHERE id = ?', [nowIso(), deviceId]);
  });
}

/** True when this phone has already read the shared cloud copy once. */
export async function hasPulledCloudRows(): Promise<boolean> {
  return !!(await getSetting<string | null>(PULLED_KEY, null));
}

/** Rows that the last pull put on this phone. The timer reads this. */
let lastApplied = 0;

export function lastPullApplied(): number {
  return lastApplied;
}

/** One pull at a time. A realtime signal and the timer may ask together. */
let pulling: Promise<number> | null = null;

export function pullCloudRows(): Promise<number> {
  if (pulling) return pulling;
  // A row that comes down is not a local change, so it must not ask for a push.
  pulling = withoutWriteSignal(pullCloudRowsOnce).finally(() => {
    pulling = null;
  });
  return pulling;
}

/** Reads the cloud rows this phone has not seen yet, oldest first. */
async function pullCloudRowsOnce(): Promise<number> {
  const businessId = await workspaceId();
  const business = await first<{ id: string }>('SELECT id FROM businesses ORDER BY created_at LIMIT 1');
  if (!business) return 0;

  const since = await getSetting<string | null>(PULLED_KEY, null);
  const hashes = await getSetting<Hashes>(HASH_KEY, {});
  let applied = 0;
  let newest = since;
  let from = 0;

  for (;;) {
    let query = supabase
      .from('cloud_rows')
      .select('table_name,row_id,data,deleted,updated_at')
      .eq('business_id', businessId)
      .order('updated_at', { ascending: true })
      .order('table_name', { ascending: true })
      .order('row_id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (since) query = query.gte('updated_at', since);
    const { data, error } = await query;
    if (error) throw new CloudRowsMissing(error.message);
    const page = (data ?? []) as CloudRow[];
    if (!page.length) break;

    await transaction(async () => {
      for (const row of page) {
        if (row.deleted) {
          await deleteLocalRow(row.table_name, row.row_id);
        } else if (row.table_name === 'business_settings' && PHONE_ONLY_SETTINGS.has(String(row.data?.key ?? ''))) {
          continue;
        } else {
          // A row that came down is not a local change, so its hash is kept.
          hashes[`${row.table_name}|${row.row_id}`] = hashOf(row.table_name, row.data);
          if (await applySharedRow(row.table_name, row.data, business.id)) applied += 1;
        }
      }
    });
    // New rows are on the phone now. Let the screens read them at once,
    // before the upload of this phone's own work starts.
    if (applied > 0) pingLiveChange();
    const last = page[page.length - 1]?.updated_at;
    if (last && (!newest || last > newest)) newest = last;
    if (page.length < PAGE) break;
    from += PAGE;
  }

  await setSetting(HASH_KEY, hashes);
  if (newest) await setSetting(PULLED_KEY, newest);
  lastApplied = applied;
  return applied;
}

async function deleteLocalRow(table: string, rowId: string): Promise<void> {
  if (LOCAL_ONLY.has(table)) return;
  try {
    if (table === 'business_settings') {
      await run('DELETE FROM business_settings WHERE key = ?', [rowId]);
    } else if (table === 'gst_settings') {
      return;
    } else {
      await run(`DELETE FROM ${quote(table)} WHERE id = ?`, [rowId]);
    }
  } catch (error) {
    console.warn(`Could not remove a ${table} row:`, error instanceof Error ? error.message : error);
  }
}

/**
 * Puts the whole shared cart on a new phone. Used at the first sign-in, before
 * the phone has a shop row. Falls back to the old snapshot download when the
 * shared table is empty.
 */
export async function restoreFromCloudRows(businessId?: string): Promise<{ rows: number }> {
  if (!(await cloudRowsAvailable())) throw new CloudRowsMissing('The shared cloud table is not ready.');
  const workspace = businessId ?? (await workspaceId());
  const rows: CloudRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('cloud_rows')
      .select('table_name,row_id,data,deleted,updated_at')
      .eq('business_id', workspace)
      .eq('deleted', false)
      .order('updated_at', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new CloudRowsMissing(error.message);
    const page = (data ?? []) as CloudRow[];
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  if (!rows.length) throw new CloudRowsMissing('The shared cloud table has no data yet.');

  const hashes: Hashes = {};
  await transaction(async () => {
    // Shop and menu first, then the sales that point at them.
    const order = [
      'businesses',
      'business_settings',
      'gst_settings',
      'users',
      'roles',
      'permissions',
      'devices',
      'categories',
      'menu_items',
      'item_variants',
      'add_ons',
      'customers',
      'suppliers',
      'ingredients',
      'recipes',
      'recipe_items',
      'employees',
      'attendance',
      'salary_records',
      'expense_categories',
      'expenses',
      'purchases',
      'purchase_items',
      'inventory_movements',
      'orders',
      'order_items',
      'payments',
      'order_events',
      'order_item_additions',
      'invoices',
      'kitchen_batches',
      'kitchen_portions',
      'kitchen_waste',
      'kitchen_item_status',
    ];
    const rank = new Map(order.map((table, index) => [table, index]));
    const sorted = [...rows].sort((a, b) => (rank.get(a.table_name) ?? 99) - (rank.get(b.table_name) ?? 99));
    for (const row of sorted) {
      if (row.table_name === 'business_settings' && PHONE_ONLY_SETTINGS.has(String(row.data?.key ?? ''))) continue;
      const keys = Object.keys(row.data ?? {});
      if (!keys.length) continue;
      try {
        await run(
          `INSERT OR REPLACE INTO ${quote(row.table_name)} (${keys.map(quote).join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
          keys.map((key) => {
            const value = row.data[key];
            if (value === null || value === undefined) return null;
            if (typeof value === 'boolean') return value ? 1 : 0;
            return typeof value === 'object' ? JSON.stringify(value) : (value as string | number);
          }),
        );
        hashes[`${row.table_name}|${row.row_id}`] = hashOf(row.table_name, row.data);
      } catch (error) {
        console.warn(`Skipped a ${row.table_name} row:`, error instanceof Error ? error.message : error);
      }
    }
  });

  await setSetting(HASH_KEY, hashes);
  const newest = rows.reduce((latest, row) => (row.updated_at > latest ? row.updated_at : latest), '');
  if (newest) await setSetting(PULLED_KEY, newest);
  await setSetting('supabase_business_id', workspace);
  const { markDataResetDone } = await import('@/db/reset');
  await markDataResetDone();
  return { rows: rows.length };
}

/** True when a problem came from a missing shared table, so the app may fall back. */
export function isCloudRowsMissing(error: unknown): boolean {
  if (error instanceof CloudRowsMissing) return true;
  const text = error instanceof Error ? error.message : '';
  return /cloud_rows|does not exist|schema cache|relation .* does not exist/i.test(text);
}
