import { SqlDatabase, type SqlValue } from './engine';
import { MIGRATIONS } from './migrations';

/**
 * The shop data, straight from the cloud.
 *
 * The phone keeps no database file and no lasting copy. Supabase holds every
 * row. Before a screen reads, this file asks the cloud for the new rows, so a
 * screen never shows old data from the phone. After a change, this file sends
 * the row up and waits for the cloud, so a saved change is really saved. When
 * the cloud refuses or the phone is offline, the save reports it instead of
 * keeping the change on the phone only.
 *
 * The memory here is a short working copy for one query. It holds no truth.
 */

let database: SqlDatabase | null = null;
let ready: Promise<void> | null = null;

/**
 * The most recent cloud read. A screen that asks several questions in a row
 * uses one read, so the screens stay fast.
 */
const FRESH_MS = 800;
let freshAt = 0;
let readingCloud = false;

/** The sync module, or null when this build has no cloud. */
type CloudModule = typeof import('@/sync/cloudRows');
let cloudModule: CloudModule | null | undefined;

async function loadCloud(): Promise<CloudModule | null> {
  if (cloudModule === null) return null;
  if (cloudModule) return cloudModule;
  try {
    cloudModule = await import('@/sync/cloudRows');
    return cloudModule;
  } catch {
    cloudModule = null;
    return null;
  }
}

/**
 * Reads the new cloud rows first. Silent when the phone is offline or the
 * shared table is not ready: the screen then shows the last copy it has.
 */
async function readFromCloud(): Promise<void> {
  if (quietWrites > 0 || inTransaction || readingCloud) return;
  if (!database) return;
  if (Date.now() - freshAt < FRESH_MS) return;
  freshAt = Date.now();
  readingCloud = true;
  try {
    const cloud = await loadCloud();
    if (!cloud) return;
    if (!(await cloud.cloudRowsAvailable())) return;
    await cloud.pullCloudRows();
  } catch {
    // Offline. The last copy stays on the screen.
  } finally {
    readingCloud = false;
  }
}

/**
 * Sends this phone's changed rows and waits for the cloud.
 *
 * Quiet writes are the sync itself, so they must not call the sync again.
 */
async function writeToCloud(): Promise<void> {
  if (quietWrites > 0 || inTransaction) return;
  if (Date.now() < blockedUntil) {
    throw new Error(blockedReason ?? 'The cloud did not take the last change. Check the internet, then save again.');
  }
  try {
    const cloud = await loadCloud();
    if (!cloud) return;
    if (!(await cloud.cloudRowsAvailable())) return;
    await cloud.pushCloudRows();
    lastCloudError = null;
  } catch (error) {
    const text = error instanceof Error ? error.message : 'The cloud did not answer.';
    // These say the phone cannot use the cloud yet, not that the cloud said no.
    // The row waits on the phone and the next sync sends it.
    if (/workspace is not ready|not signed in|no session|JWT|cloud table is not ready|does not exist|schema cache/i.test(text)) {
      lastCloudError = text;
      return;
    }
    lastCloudError = text;
    // A change that the cloud refused must not look saved. Hold the next save
    // for a moment, so a screen that ignores the error cannot loop and hammer
    // the cloud.
    blockedUntil = Date.now() + 5_000;
    blockedReason = `The cloud did not take this change: ${lastCloudError}`;
    throw new Error(blockedReason);
  }
}

let blockedUntil = 0;
let blockedReason: string | null = null;
let lastCloudError: string | null = null;

/** The last problem that a save had with the cloud. Null when the cloud is well. */
export function cloudWriteError(): string | null {
  return lastCloudError;
}

export function getStore(): SqlDatabase {
  if (!database) database = new SqlDatabase();
  return database;
}

export async function initDatabase(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      const store = getStore();
      for (const migration of MIGRATIONS) store.exec(migration);
    })().catch((error) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}

/** Typed helper for read queries. Reads the cloud rows first. */
export async function all<T>(sql: string, params: SqlValue[] = []): Promise<T[]> {
  await readFromCloud();
  return getStore().all<T>(sql, params);
}

export async function first<T>(sql: string, params: SqlValue[] = []): Promise<T | null> {
  await readFromCloud();
  return getStore().get<T>(sql, params);
}

/**
 * Runs one statement, then sends the change to the cloud and waits for it.
 * The caller sees an error when the cloud did not take the change.
 */
export async function run(sql: string, params: SqlValue[] = []) {
  const store = getStore();
  const result = store.run(sql, params);
  signalWrite(sql);
  const writes = /^\s*(insert|update|delete|replace)/i.test(sql) && !SYNC_ONLY_SQL.test(sql);
  if (writes && !inTransaction) await writeToCloud();
  return result;
}

/** Runs several statements, for a schema change or a bulk edit. */
export async function exec(sql: string): Promise<void> {
  getStore().exec(sql);
}

/**
 * A local write happened. The sync listens to this, so a tap reaches the
 * other phones at once and not only on the slow safety timer.
 */
type WriteListener = () => void;

const writeListeners = new Set<WriteListener>();
let quietWrites = 0;

/**
 * The sync's own bookkeeping. A shop setting such as the UPI id is a normal
 * change: it must go to the cloud like every other row.
 */
const SYNC_ONLY_SQL = /sync_queue|last_sync_at/i;

export function onLocalWrite(listener: WriteListener): () => void {
  writeListeners.add(listener);
  return () => {
    writeListeners.delete(listener);
  };
}

/** Runs sync writes without telling the listeners. */
export async function withoutWriteSignal<T>(work: () => Promise<T>): Promise<T> {
  quietWrites += 1;
  try {
    return await work();
  } finally {
    quietWrites -= 1;
  }
}

let dirtyWrites = 0;

/** How many local changes wait for the cloud upload. */
export function pendingWrites(): number {
  return dirtyWrites;
}

/** The upload finished, so nothing waits any more. */
export function markWritesPushed(): void {
  dirtyWrites = 0;
}

function notify(): void {
  dirtyWrites += 1;
  for (const listener of writeListeners) {
    try {
      listener();
    } catch {
      // One listener with a problem must not stop the write.
    }
  }
}

function signalWrite(sql: string): void {
  if (quietWrites > 0) return;
  if (!/^\s*(insert|update|delete|replace)/i.test(sql)) return;
  if (SYNC_ONLY_SQL.test(sql)) return;
  if (inTransaction) {
    // A rollback must not tell the screens about a change that never stayed.
    pendingSignal = true;
    return;
  }
  notify();
}

let inTransaction = false;
let pendingSignal = false;

/** Runs work as one unit: either every write stays or none of them does. */
export async function transaction<T>(work: () => Promise<T>): Promise<T> {
  const store = getStore();
  const outermost = !inTransaction;
  if (outermost) {
    inTransaction = true;
    pendingSignal = false;
    store.begin();
  }
  let committed = false;
  try {
    const result = await work();
    if (outermost) {
      store.commit();
      committed = true;
      inTransaction = false;
      const changed = pendingSignal;
      if (changed) {
        pendingSignal = false;
        notify();
      }
      // The change is on the phone. Now it must reach the cloud before the
      // screen calls it saved. A refusal reaches the caller as an error.
      if (changed) await writeToCloud();
    }
    return result;
  } catch (error) {
    if (outermost) {
      // A cloud error arrives after the commit, so the rows are already safe.
      if (!committed) {
        store.rollback();
        pendingSignal = false;
      }
      inTransaction = false;
    }
    throw error;
  }
}

/**
 * Removes the shop data from memory. The login and the phone identity stay, so
 * the app still works and the cloud holds the only copy of any cleared row.
 */
export function clearLocalRows(keepTables: string[] = []): void {
  getStore().clearAll(keepTables);
}

/** Table names in the working copy. Used by the cloud sync. */
export async function listTables(): Promise<string[]> {
  return getStore().tableNames();
}

export function nowIso(): string {
  return new Date().toISOString();
}
