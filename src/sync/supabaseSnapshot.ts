import * as Crypto from 'expo-crypto';
import { all, first, nowIso, run, transaction } from '@/db/client';
import { getDeviceId } from '@/data/auth';
import { getSetting, requireBusiness, setSetting } from '@/data/settings';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

type TableInfo = { name: string };
type ColumnInfo = { name: string; pk: number };
type SnapshotTable = { table_name: string; rows: Record<string, unknown>[] };

const OMIT_TABLES = new Set(['sync_queue']);
const OMIT_COLUMNS = new Set(['sync_status', 'last_sync_at']);
export const CHUNK_SIZE = 40;

/**
 * Saved settings that belong to one phone only. A backup must never carry the
 * owner's login session or device identity to another phone, or a manager who
 * restores the backup would open the cart as the owner.
 */
const PHONE_ONLY_SETTINGS = [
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
  'cloud_rows_read_at',
];
const PHONE_ONLY_FILTER = PHONE_ONLY_SETTINGS.map((key) => `'${key}'`).join(', ');

export class SnapshotSetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotSetupError';
  }
}

export class SnapshotDeferredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotDeferredError';
  }
}

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

async function collectSnapshot(): Promise<{ tables: SnapshotTable[]; rowCount: number; digest: string }> {
  const tableNames = await all<TableInfo>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`,
  );
  const tables: SnapshotTable[] = [];
  let rowCount = 0;

  for (const { name } of tableNames) {
    if (OMIT_TABLES.has(name)) continue;
    const columns = await all<ColumnInfo>(`PRAGMA table_info(${quoteIdentifier(name)})`);
    const included = columns.map((column) => column.name).filter((column) => !OMIT_COLUMNS.has(column));
    if (!included.length) continue;

    const projection = included.map(quoteIdentifier).join(', ');
    const localFilter = name === 'business_settings' ? ` WHERE ${quoteIdentifier('key')} NOT IN (${PHONE_ONLY_FILTER})` : '';
    const primaryKeys = columns.filter((column) => column.pk > 0).sort((a, b) => a.pk - b.pk).map((column) => quoteIdentifier(column.name));
    const ordering = primaryKeys.length ? ` ORDER BY ${primaryKeys.join(', ')}` : '';
    const rows = await all<Record<string, unknown>>(`SELECT ${projection} FROM ${quoteIdentifier(name)}${localFilter}${ordering}`);
    if (rows.length) {
      tables.push({ table_name: name, rows });
      rowCount += rows.length;
    }
  }

  const serialized = JSON.stringify(tables);
  const digest = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, serialized);
  return { tables, rowCount, digest };
}

/**
 * Links the cloud workspace on the first sync, with no extra steps.
 * 1. The phone remembers a workspace: use it.
 * 2. The signed-in account is already a member of a workspace: link it.
 * 3. No workspace yet and the account is the owner: create one.
 * A manager with no workspace is asked to get added by the owner.
 */
export async function ensureCloudWorkspace(sessionEmail: string | null): Promise<string> {
  const saved = await getSetting<string | null>('supabase_business_id', null);

  const { data, error } = await supabase
    .from('cloud_businesses')
    .select('id,name')
    .order('created_at', { ascending: true })
    .limit(5);
  if (error) throw new SnapshotSetupError(`Could not read cloud workspaces: ${error.message}`);
  const workspaces = (data ?? []) as { id: string; name: string }[];

  const local = sessionEmail
    ? ((await first<{ role: string }>('SELECT role FROM users WHERE lower(email) = lower(?) LIMIT 1', [sessionEmail]))?.role ?? null)
    : null;

  const chosen = (saved && workspaces.find((item) => item.id === saved)?.id) || workspaces[0]?.id || null;
  if (chosen) {
    if (chosen !== saved) await setSetting('supabase_business_id', chosen);
    await shareWorkspaceWithManagers(chosen, local);
    return chosen;
  }

  if (local !== 'admin') {
    throw new SnapshotSetupError(
      'This manager is not in the owner cloud workspace yet. Ask the owner to add this email in Managers, then tap Sync now again.',
    );
  }

  const business = await requireBusiness();
  const name = business.cart_name || business.name || 'FRYZ';
  const { data: created, error: createError } = await supabase.rpc('create_cloud_business', { business_name: name });
  if (createError) throw new SnapshotSetupError(`Could not create the cloud workspace: ${createError.message}`);
  const id = String(created);
  await setSetting('supabase_business_id', id);
  await shareWorkspaceWithManagers(id, 'admin');
  return id;
}

/** Adds every local manager to the cloud workspace. Returns a short report. */
async function shareWorkspaceWithManagers(workspaceId: string, role: string | null): Promise<string> {
  if (role !== 'admin') return 'Only the owner can add managers to the cloud workspace.';
  const managers = await all<{ email: string }>("SELECT email FROM users WHERE role = 'manager' AND active = 1 AND email IS NOT NULL");
  if (!managers.length) return 'No local managers to add.';
  const lines: string[] = [];
  for (const { email } of managers) {
    const { error } = await supabase.rpc('add_cloud_member_by_email', { target_business_id: workspaceId, member_email: email });
    lines.push(error ? `${email}: ${error.message}` : `${email}: added`);
  }
  const report = lines.join('\n');
  await setSetting('cloud_member_sync_result', report);
  return report;
}

export async function syncCloudMembers(): Promise<string> {
  const session = await supabase.auth.getSession();
  if (!session.data.session) throw new Error('Sign in to the cloud first.');
  const email = session.data.session.user.email ?? null;
  const workspaceId = await ensureCloudWorkspace(email);
  const local = email
    ? ((await first<{ role: string }>('SELECT role FROM users WHERE lower(email) = lower(?) LIMIT 1', [email]))?.role ?? null)
    : null;
  return shareWorkspaceWithManagers(workspaceId, local);
}

/**
 * Pulls the newest completed cloud backup for the signed-in account into this
 * phone. Use it on a new phone: sign in, then the cart data comes down.
 * It replaces local business data with the cloud copy.
 */
export async function restoreLatestCloudSnapshot(): Promise<{ tables: number; rows: number; businessId: string }> {
  if (!isSupabaseConfigured()) throw new SnapshotSetupError('Add the Supabase project URL and anon key first.');
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!sessionData.session) throw new SnapshotSetupError('Sign in to the cloud first.');

  const { data: workspaceRows, error: wsError } = await supabase
    .from('cloud_businesses')
    .select('id,name')
    .order('created_at', { ascending: true });
  if (wsError) throw new SnapshotSetupError(`Could not read cloud workspaces: ${wsError.message}`);
  const workspaces = (workspaceRows ?? []) as { id: string; name: string }[];
  if (!workspaces.length) throw new SnapshotSetupError('This account has no cloud workspace yet.');

  const saved = await getSetting<string | null>('supabase_business_id', null);
  const businessId = (saved && workspaces.find((item) => item.id === saved)?.id) || workspaces[0].id;

  const { data: runRows, error: runError } = await supabase
    .from('cloud_snapshot_runs')
    .select('id,completed_at')
    .eq('business_id', businessId)
    .eq('status', 'complete')
    .order('completed_at', { ascending: false })
    .limit(1);
  if (runError) throw new SnapshotSetupError(`Could not read cloud backups: ${runError.message}`);
  const latestRun = (runRows ?? [])[0] as { id: string } | undefined;
  if (!latestRun) throw new SnapshotSetupError('This account has no completed cloud backup yet. Upload one from the phone that has your data.');

  const { data: chunkRows, error: chunkError } = await supabase
    .from('cloud_snapshot_chunks')
    .select('table_name,chunk_index,rows')
    .eq('run_id', latestRun.id)
    .order('chunk_index', { ascending: true });
  if (chunkError) throw new SnapshotSetupError(`Could not download the backup: ${chunkError.message}`);

  const tables: Record<string, Record<string, unknown>[]> = {};
  for (const chunk of (chunkRows ?? []) as { table_name: string; rows: Record<string, unknown>[] }[]) {
    if (!tables[chunk.table_name]) tables[chunk.table_name] = [];
    tables[chunk.table_name].push(...chunk.rows);
  }

  const payload = JSON.stringify({ format: 'fryz-backup', version: 1, createdAt: nowIso(), tables });
  const { restoreBackup } = await import('@/data/backup');
  const result = await restoreBackup(payload);
  // An older backup can still hold the owner's login session and device id.
  // Delete them, so this phone signs in with its own account only.
  await run(`DELETE FROM business_settings WHERE ${quoteIdentifier('key')} IN ('auth_session', 'device_id', 'device_slot')`);
  await setSetting('supabase_business_id', businessId);
  return { tables: result.tables, rows: result.rows, businessId };
}

/**
 * Shared data is the menu and the shop settings. The owner and the manager must
 * see the same menu, the same UPI IDs and the same receipt text on every phone.
 * The upload sends this phone's copy to the cloud. This pull brings the newest
 * copy of every phone back down, so the phones meet at the same page.
 */
/** Every table the owner and the manager must see the same way. */
const SHARED_GROUPS = [
  ['businesses', 'gst_settings', 'business_settings'],
  ['categories', 'menu_items', 'item_variants', 'add_ons'],
  ['customers', 'suppliers', 'ingredients', 'recipes', 'recipe_items'],
  ['employees', 'attendance', 'salary_records', 'expense_categories', 'expenses'],
  ['purchases', 'purchase_items', 'inventory_movements'],
  ['orders', 'order_items', 'payments', 'order_events', 'order_item_additions', 'invoices'],
  ['kitchen_item_status'],
] as const;
const SHARED_TABLES = SHARED_GROUPS.flat() as unknown as string[];
const SHARED_FILTER = SHARED_TABLES.map((name) => `'${name}'`).join(', ');

/** Tables with an updated_at column: the newer edit wins. */
async function tableColumns(table: string): Promise<string[]> {
  const columns = await all<ColumnInfo>(`PRAGMA table_info(${quoteIdentifier(table)})`);
  return columns.map((column) => column.name);
}

type ColumnDetails = { name: string; type: string; notnull: number; dflt_value: string | null; pk: number };

const columnCache = new Map<string, ColumnDetails[]>();

async function tableDetails(table: string): Promise<ColumnDetails[]> {
  const cached = columnCache.get(table);
  if (cached) return cached;
  const columns = await all<ColumnDetails>(`PRAGMA table_info(${quoteIdentifier(table)})`);
  columnCache.set(table, columns);
  return columns;
}

async function resolveCloudWorkspace(): Promise<{ workspaceId: string; business: { id: string; name: string } }> {
  if (!isSupabaseConfigured()) throw new SnapshotSetupError('Add the Supabase project URL and anon key first.');
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!sessionData.session) throw new SnapshotSetupError('Sign in to the cloud first.');

  const { data: workspaceRows, error: wsError } = await supabase
    .from('cloud_businesses')
    .select('id')
    .order('created_at', { ascending: true });
  if (wsError) throw new SnapshotSetupError(`Could not read cloud workspaces: ${wsError.message}`);
  const workspaces = (workspaceRows ?? []) as { id: string }[];
  if (!workspaces.length) throw new SnapshotSetupError('This account has no cloud workspace yet.');
  const saved = await getSetting<string | null>('supabase_business_id', null);
  const workspaceId = (saved && workspaces.find((item) => item.id === saved)?.id) || workspaces[0].id;
  const business = await requireBusiness();
  return { workspaceId, business: { id: business.id, name: business.name } };
}

type SharedChunk = { table_name: string; rows: Record<string, unknown>[] };

const CHUNK_PAGE = 500;

async function downloadSharedTables(runIds: string[]): Promise<Record<string, Record<string, unknown>[]>> {
  const tables: Record<string, Record<string, unknown>[]> = {};
  for (const runId of runIds) {
    // Sales grow every day, so read the chunks page by page.
    for (let from = 0; ; from += CHUNK_PAGE) {
      const { data, error } = await supabase
        .from('cloud_snapshot_chunks')
        .select('table_name,rows')
        .eq('run_id', runId)
        .in('table_name', SHARED_TABLES)
        .order('chunk_index', { ascending: true })
        .range(from, from + CHUNK_PAGE - 1);
      if (error) throw new SnapshotSetupError(`Could not download the shop data: ${error.message}`);
      const page = (data ?? []) as SharedChunk[];
      for (const chunk of page) {
        if (!tables[chunk.table_name]) tables[chunk.table_name] = [];
        tables[chunk.table_name].push(...chunk.rows);
      }
      if (page.length < CHUNK_PAGE) break;
    }
  }
  return tables;
}

/**
 * Writes one shared row on this phone. A newer local edit is kept, so a pull
 * never undoes work that this phone has not uploaded yet.
 */
export async function applySharedRow(
  table: string,
  row: Record<string, unknown>,
  businessId: string,
): Promise<boolean> {
  // The invoice counter belongs to one phone. Copying it would give two phones
  // the same invoice number, so this phone keeps its own counter.
  const details = (await tableDetails(table)).filter(
    (column) => !(table === 'gst_settings' && column.name === 'next_invoice_no'),
  );
  if (!details.length) return false;

  // Two phones can print token 5 on the same day. The token stays unique per
  // day on this phone, so a pulled order with a taken token takes the next free
  // number instead of pushing out the local order.
  if (table === 'orders') {
    const businessDate = String(row.business_date ?? '');
    const tokenNo = Number(row.token_no ?? 0);
    const clash = await first<{ id: string }>(
      'SELECT id FROM orders WHERE business_date = ? AND token_no = ?',
      [businessDate, tokenNo],
    );
    if (clash && clash.id !== String(row.id ?? '')) {
      const top = await first<{ t: number | null }>(
        'SELECT MAX(token_no) AS t FROM orders WHERE business_date = ?',
        [businessDate],
      );
      row = { ...row, token_no: Math.min(999, (top?.t ?? 0) + 1) };
    }
  }
  if (table === 'business_settings') {
    const key = String(row.key ?? '');
    if (!key || PHONE_ONLY_SETTINGS.includes(key)) return false;
  }
  // A waiter can add items to a token while offline. The order itself carries
  // updated_at, but order_items does not, so keep the local lines until the
  // order is uploaded.
  if (table === 'order_items') {
    const localItem = await first<{ order_id: string }>('SELECT order_id FROM order_items WHERE id = ?', [String(row.id ?? '')]);
    if (localItem) {
      const parent = await first<{ sync_status: string }>('SELECT sync_status FROM orders WHERE id = ?', [localItem.order_id]);
      if (parent?.sync_status === 'pending') return false;
    }
  }

  // An older cloud backup can leave out a column that this phone requires, for
  // example payments.sync_status. A missing column keeps the local value or the
  // table default instead of writing NULL over a NOT NULL rule.
  const columns: string[] = [];
  const values: (string | number | null)[] = [];
  for (const column of details) {
    const isKey = column.pk > 0 || (table === 'business_settings' && column.name === 'key');
    if (column.name === 'business_id' || (column.name === 'id' && table === 'businesses')) {
      columns.push(column.name);
      values.push(businessId);
      continue;
    }
    const raw = row[column.name];
    if (raw !== undefined && raw !== null) {
      columns.push(column.name);
      values.push(typeof raw === 'object' ? JSON.stringify(raw) : (raw as string | number));
      continue;
    }
    const required = column.notnull === 1 && !column.dflt_value;
    if (isKey) {
      // A row with no key cannot be written. Leave it out.
      console.warn(`Skipped a ${table} row without ${column.name}.`);
      return false;
    }
    if (!required) continue;
    // A required value that the cloud row does not carry makes a broken row.
    // Leave that row out instead of writing a half payment or a half order.
    if (column.name !== 'idempotency_key') {
      console.warn(`Skipped a ${table} row without ${column.name}.`);
      return false;
    }
    columns.push(column.name);
    values.push(String(row.id ?? ''));
  }
  if (!columns.length) return false;

  const where =
    table === 'business_settings'
      ? { sql: 'business_id = ? AND key = ?', args: [businessId, String(row.key ?? '')] }
      : table === 'gst_settings' || table === 'businesses'
        ? { sql: table === 'gst_settings' ? 'business_id = ?' : 'id = ?', args: [businessId] }
        : { sql: 'id = ?', args: [String(row.id ?? '')] };
  const local = await first<Record<string, unknown>>(
    `SELECT * FROM ${quoteIdentifier(table)} WHERE ${where.sql}`,
    where.args,
  );

  if (local && columns.includes('updated_at')) {
    const localAt = String(local.updated_at ?? '');
    const cloudAt = String(row.updated_at ?? '');
    if (localAt && cloudAt && localAt >= cloudAt) return false;
  }

  const conflict =
    table === 'business_settings' ? '(business_id, key)' : table === 'gst_settings' ? '(business_id)' : '(id)';
  const insertColumns = columns.map(quoteIdentifier).join(', ');
  const placeholders = columns.map(() => '?').join(', ');
  const updates = columns
    .filter((name) => name !== 'id' && name !== 'business_id' && name !== 'key')
    .map((name) => `${quoteIdentifier(name)} = excluded.${quoteIdentifier(name)}`)
    .join(', ');
  const statement = updates
    ? `INSERT INTO ${quoteIdentifier(table)} (${insertColumns}) VALUES (${placeholders}) ON CONFLICT${conflict} DO UPDATE SET ${updates}`
    : `INSERT INTO ${quoteIdentifier(table)} (${insertColumns}) VALUES (${placeholders}) ON CONFLICT${conflict} DO NOTHING`;
  await run(statement, values);
  return true;
}

/**
 * Brings the menu and the shop settings from the cloud to this phone: UPI IDs,
 * receipt text, printer defaults, shop details, GST, categories, menu items,
 * variants and add-ons. Orders and logins stay on this phone. Every phone that
 * uses the same cloud workspace ends up with the same menu and the same settings.
 */
/**
 * The newest complete backup of every other phone from the last week. This
 * phone already holds its own copy, so its own backup is never listed.
 */
async function latestCloudRuns(
  workspaceId: string,
): Promise<{ latest: { deviceId: string; runId: string }[]; anyRun: boolean }> {
  const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const { data: runRows, error: runError } = await supabase
    .from('cloud_snapshot_runs')
    .select('id,device_id,completed_at')
    .eq('business_id', workspaceId)
    .eq('status', 'complete')
    .gte('completed_at', since)
    .order('completed_at', { ascending: false })
    .limit(20);
  if (runError) throw new SnapshotSetupError(`Could not read cloud backups: ${runError.message}`);
  const runs = (runRows ?? []) as { id: string; device_id: string; completed_at: string }[];
  const deviceId = await getDeviceId();
  const latest: { deviceId: string; runId: string }[] = [];
  const seen = new Set<string>();
  for (const run of runs) {
    if (seen.has(run.device_id)) continue;
    seen.add(run.device_id);
    if (run.device_id === deviceId) continue;
    latest.push({ deviceId: run.device_id, runId: run.id });
    if (latest.length >= 3) break;
  }
  return { latest, anyRun: runs.length > 0 };
}

/**
 * True when another phone uploaded a backup that this phone has not read yet.
 * The live sync uses this to decide when a pull is needed.
 */
export async function hasNewerCloudBackup(): Promise<boolean> {
  const { workspaceId } = await resolveCloudWorkspace();
  const { latest } = await latestCloudRuns(workspaceId);
  const pulled = await getSetting<Record<string, string>>('shared_pull_runs', {});
  return latest.some((run) => pulled[run.deviceId] !== run.runId);
}

export async function pullSharedData(): Promise<{ tables: number; rows: number }> {
  const { workspaceId, business } = await resolveCloudWorkspace();

  const { latest: latestPerDevice, anyRun } = await latestCloudRuns(workspaceId);
  if (!anyRun) {
    throw new SnapshotSetupError('The cloud has no complete backup yet. Upload one from the owner phone first.');
  }

  // A phone that has not uploaded since the last pull has nothing new. Skip it,
  // so a sync downloads only the changed backups, not every old one.
  const pulled = await getSetting<Record<string, string>>('shared_pull_runs', {});
  const due = latestPerDevice.filter((run) => pulled[run.deviceId] !== run.runId);
  if (!due.length) {
    await setSetting('supabase_business_id', workspaceId);
    await setSetting('last_shared_pull_at', nowIso());
    return { tables: 0, rows: 0 };
  }

  // Newest last. Tables without updated_at (order_items) take the last write,
  // so a fresh copy must never lose to an older one from another phone.
  const applyRuns = [...due].reverse();
  const runIdOf = new Map(applyRuns.map((run) => [run.runId, run]));
  const tablesPerRun = await Promise.all(applyRuns.map((run) => downloadSharedTables([run.runId])));
  const tables: Record<string, Record<string, unknown>[]> = {};
  for (const runTables of tablesPerRun) {
    for (const [name, rows] of Object.entries(runTables)) {
      if (!tables[name]) tables[name] = [];
      tables[name].push(...rows);
    }
  }
  if (!runIdOf.size) return { tables: 0, rows: 0 };
  let rows = 0;
  await transaction(async () => {
    // Shop details and GST first, then the menu, so items always find their shop.
    for (const group of SHARED_GROUPS) {
      for (const table of group) {
        for (const row of tables[table] ?? []) {
          if (await applySharedRow(table, row, business.id)) rows += 1;
        }
      }
    }
    await run('UPDATE businesses SET name = COALESCE(NULLIF(name, \'\'), ?) WHERE id = ?', [business.name, business.id]);
  });

  const nextPulled = { ...pulled };
  for (const run of due) nextPulled[run.deviceId] = run.runId;
  await setSetting('shared_pull_runs', nextPulled);
  await setSetting('supabase_business_id', workspaceId);
  await setSetting('last_shared_pull_at', nowIso());
  return { tables: Object.keys(tables).length, rows };
}

export async function uploadSupabaseSnapshot(): Promise<{ pushed: number; remaining: number; unchanged?: boolean }> {
  if (!isSupabaseConfigured()) throw new SnapshotSetupError('Add the Supabase project URL and anon key to the app environment first.');
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!sessionData.session) throw new SnapshotSetupError('Sign in to Supabase from Sync settings before uploading.');

  const sessionEmail = sessionData.session.user.email ?? null;
  const cloudBusinessId = await ensureCloudWorkspace(sessionEmail);

  // A waiter phone keeps tokens open all day. The snapshot must still go up, so
  // the kitchen and the owner see each new order within seconds. The digest
  // check below keeps an unchanged phone from uploading again.
  const deviceId = await getDeviceId();

  const snapshotDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const snapshot = await collectSnapshot();
  const { data: existing, error: lookupError } = await supabase
    .from('cloud_snapshot_runs')
    .select('id, content_sha256, status')
    .eq('business_id', cloudBusinessId)
    .eq('device_id', deviceId)
    .eq('snapshot_date', snapshotDate)
    .eq('status', 'complete')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (lookupError) throw lookupError;

  if (existing?.status === 'complete' && existing.content_sha256 === snapshot.digest) {
    await acknowledgeLocalSnapshot(deviceId, snapshot.digest);
    return { pushed: 0, remaining: 0, unchanged: true };
  }

  const runPayload = {
    business_id: cloudBusinessId,
    device_id: deviceId,
    snapshot_date: snapshotDate,
    content_sha256: snapshot.digest,
    status: 'uploading',
    row_count: snapshot.rowCount,
    chunk_count: snapshot.tables.reduce((sum, table) => sum + Math.ceil(table.rows.length / CHUNK_SIZE), 0),
    completed_at: null,
  };
  const { data: runRow, error: runError } = await supabase
    .from('cloud_snapshot_runs')
    .insert(runPayload)
    .select('id')
    .single();
  if (runError) throw runError;

  let pushed = 0;
  for (const table of snapshot.tables) {
    for (let offset = 0, chunkIndex = 0; offset < table.rows.length; offset += CHUNK_SIZE, chunkIndex += 1) {
      const rows = table.rows.slice(offset, offset + CHUNK_SIZE);
      const { error } = await supabase.from('cloud_snapshot_chunks').insert({
        run_id: runRow.id,
        table_name: table.table_name,
        chunk_index: chunkIndex,
        rows,
      });
      if (error) throw error;
      pushed += rows.length;
      // Small pause between chunks. Big uploads stay steady on a weak shop
      // connection, and a live order still reaches the kitchen fast.
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
  }

  await assertSnapshotStable(snapshot.digest);

  const { error: completeError } = await supabase
    .from('cloud_snapshot_runs')
    .update({ status: 'complete', completed_at: nowIso() })
    .eq('id', runRow.id);
  if (completeError) throw completeError;

  await acknowledgeLocalSnapshot(deviceId, snapshot.digest);
  return { pushed, remaining: 0 };
}

async function assertSnapshotStable(expectedDigest: string): Promise<void> {
  const latest = await collectSnapshot();
  if (latest.digest !== expectedDigest) {
    throw new SnapshotDeferredError('Local data changed during upload. The snapshot will retry after changes settle.');
  }
}

async function acknowledgeLocalSnapshot(deviceId: string, expectedDigest: string): Promise<void> {
  const tables = await all<TableInfo>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`,
  );
  await transaction(async () => {
    await assertSnapshotStable(expectedDigest);
    await run('DELETE FROM sync_queue');
    for (const { name } of tables) {
      const columns = await all<ColumnInfo>(`PRAGMA table_info(${quoteIdentifier(name)})`);
      if (!columns.some((column) => column.name === 'sync_status')) continue;
      await run(`UPDATE ${quoteIdentifier(name)} SET sync_status = 'synced'`);
    }
    await run('UPDATE devices SET last_sync_at = ? WHERE id = ?', [nowIso(), deviceId]);
  });
}
