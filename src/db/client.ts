import { SqlDatabase, type SqlValue } from './engine';
import { MIGRATIONS } from './migrations';

/**
 * The working copy of the shop data.
 *
 * There is no database file. Every row lives in memory, and Supabase holds the
 * only lasting copy: the sync sends each change up and Realtime brings the
 * other phones' changes down. When the app closes, the memory goes away and
 * the next open loads the cart from the cloud again.
 */

let database: SqlDatabase | null = null;
let ready: Promise<void> | null = null;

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

/** Typed helper for read queries. */
export async function all<T>(sql: string, params: SqlValue[] = []): Promise<T[]> {
  return getStore().all<T>(sql, params);
}

export async function first<T>(sql: string, params: SqlValue[] = []): Promise<T | null> {
  return getStore().get<T>(sql, params);
}

/** Runs a statement and returns how many rows it touched. */
export async function run(sql: string, params: SqlValue[] = []) {
  const store = getStore();
  const result = store.run(sql, params);
  signalWrite(sql);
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

/** Writes that the sync itself makes must not start another sync. */
const SYNC_ONLY_SQL = /sync_queue|business_settings|last_sync_at|sync_status\s*=\s*'synced'/i;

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
  try {
    const result = await work();
    if (outermost) {
      store.commit();
      inTransaction = false;
      if (pendingSignal) {
        pendingSignal = false;
        notify();
      }
    }
    return result;
  } catch (error) {
    if (outermost) {
      store.rollback();
      inTransaction = false;
      pendingSignal = false;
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
