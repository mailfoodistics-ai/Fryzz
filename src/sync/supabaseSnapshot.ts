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
const CHUNK_SIZE = 40;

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
  'cloud_member_sync_result',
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
 * Copies the shop settings from the newest cloud backup to this phone: the UPI
 * IDs, the receipt text, the printer defaults and the shop details. It does not
 * touch orders, menu or login data. A manager taps this to see the owner's new
 * UPI ID without a full restore.
 */
export async function pullShopSettings(): Promise<string[]> {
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
  const businessId = (saved && workspaces.find((item) => item.id === saved)?.id) || workspaces[0].id;

  const { data: runRows, error: runError } = await supabase
    .from('cloud_snapshot_runs')
    .select('id')
    .eq('business_id', businessId)
    .eq('status', 'complete')
    .order('completed_at', { ascending: false })
    .limit(1);
  if (runError) throw new SnapshotSetupError(`Could not read cloud backups: ${runError.message}`);
  const latestRun = (runRows ?? [])[0] as { id: string } | undefined;
  if (!latestRun) throw new SnapshotSetupError('The cloud has no complete backup yet. Upload one from the owner phone first.');

  const { data: chunkRows, error: chunkError } = await supabase
    .from('cloud_snapshot_chunks')
    .select('table_name,rows')
    .eq('run_id', latestRun.id)
    .in('table_name', ['business_settings', 'businesses', 'gst_settings']);
  if (chunkError) throw new SnapshotSetupError(`Could not download the settings: ${chunkError.message}`);

  const tables: Record<string, Record<string, unknown>[]> = {};
  for (const chunk of (chunkRows ?? []) as { table_name: string; rows: Record<string, unknown>[] }[]) {
    if (!tables[chunk.table_name]) tables[chunk.table_name] = [];
    tables[chunk.table_name].push(...chunk.rows);
  }

  const business = await requireBusiness();
  const copiedKeys: string[] = [];
  const text = (value: unknown) => (value === null || value === undefined ? null : String(value));

  await transaction(async () => {
    for (const row of tables.business_settings ?? []) {
      const key = String(row.key ?? '');
      if (!key || PHONE_ONLY_SETTINGS.includes(key)) continue;
      const value = typeof row.value === 'string' ? row.value : JSON.stringify(row.value ?? null);
      await run(
        `INSERT INTO business_settings (business_id, key, value, updated_at) VALUES (?,?,?,?)
         ON CONFLICT(business_id, key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`,
        [business.id, key, value, nowIso()],
      );
      copiedKeys.push(key);
    }

    const shop = (tables.businesses ?? [])[0];
    if (shop) {
      await run(
        `UPDATE businesses SET name=?, cart_name=?, logo_uri=?, phone=?, email=?, address=?, landmark=?, maps_url=?, latitude=?, longitude=?, updated_at=? WHERE id=?`,
        [
          text(shop.name) ?? business.name,
          text(shop.cart_name),
          text(shop.logo_uri),
          text(shop.phone),
          text(shop.email),
          text(shop.address),
          text(shop.landmark),
          text(shop.maps_url),
          text(shop.latitude),
          text(shop.longitude),
          nowIso(),
          business.id,
        ],
      );
    }

    const gst = (tables.gst_settings ?? [])[0];
    if (gst) {
      await run(
        `UPDATE gst_settings SET enabled=?, gstin=?, inclusive=?, cgst_rate=?, sgst_rate=?, igst_rate=?, invoice_prefix=?, place_of_supply=? WHERE business_id=?`,
        [
          Number(gst.enabled ?? 0),
          text(gst.gstin),
          Number(gst.inclusive ?? 1),
          Number(gst.cgst_rate ?? 0),
          Number(gst.sgst_rate ?? 0),
          Number(gst.igst_rate ?? 0),
          text(gst.invoice_prefix) ?? 'INV',
          text(gst.place_of_supply),
          business.id,
        ],
      );
    }
  });

  await setSetting('supabase_business_id', businessId);
  return copiedKeys;
}

export async function uploadSupabaseSnapshot(): Promise<{ pushed: number; remaining: number; unchanged?: boolean }> {
  if (!isSupabaseConfigured()) throw new SnapshotSetupError('Add the Supabase project URL and anon key to the app environment first.');
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw sessionError;
  if (!sessionData.session) throw new SnapshotSetupError('Sign in to Supabase from Sync settings before uploading.');

  const sessionEmail = sessionData.session.user.email ?? null;
  const cloudBusinessId = await ensureCloudWorkspace(sessionEmail);

  const openOrders = await first<{ count: number }>(
    `SELECT COUNT(*) AS count FROM orders WHERE status NOT IN ('completed', 'cancelled')`,
  );
  if ((openOrders?.count ?? 0) > 0) {
    throw new SnapshotDeferredError(`Cloud sync is paused while ${openOrders?.count} order${openOrders?.count === 1 ? ' is' : 's are'} still open.`);
  }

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
      // Small pause between chunks. Big uploads stay steady and reliable on a
      // weak shop connection instead of timing out.
      await new Promise((resolve) => setTimeout(resolve, 250));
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
  const active = await first<{ count: number }>(`SELECT COUNT(*) AS count FROM orders WHERE status NOT IN ('completed', 'cancelled')`);
  if ((active?.count ?? 0) > 0) {
    throw new SnapshotDeferredError('A new order started during upload. The snapshot will retry after it is finished.');
  }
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
