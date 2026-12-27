import * as SQLite from 'expo-sqlite';
import { drizzle, type ExpoSQLiteDatabase } from 'drizzle-orm/expo-sqlite';
import * as schema from './schema';
import { MIGRATIONS } from './migrations';

const DB_NAME = 'fryz.db';

let sqlite: SQLite.SQLiteDatabase | null = null;
let orm: ExpoSQLiteDatabase<typeof schema> | null = null;

export async function getSqlite(): Promise<SQLite.SQLiteDatabase> {
  if (!sqlite) {
    sqlite = await SQLite.openDatabaseAsync(DB_NAME);
  }
  return sqlite;
}

export async function getOrm(): Promise<ExpoSQLiteDatabase<typeof schema>> {
  if (!orm) {
    orm = drizzle(await getSqlite(), { schema });
  }
  return orm;
}

let ready: Promise<void> | null = null;

export function initDatabase(): Promise<void> {
  if (!ready) {
    ready = (async () => {
      const db = await getSqlite();
      await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
      const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
      let version = row?.user_version ?? 0;
      for (let i = version; i < MIGRATIONS.length; i += 1) {
        await db.execAsync(MIGRATIONS[i]);
        version = i + 1;
        await db.execAsync(`PRAGMA user_version = ${version}`);
      }
    })().catch((error) => {
      ready = null;
      throw error;
    });
  }
  return ready;
}

/** Typed helper for read queries. */
export async function all<T>(sql: string, params: SQLite.SQLiteBindValue[] = []): Promise<T[]> {
  const db = await getSqlite();
  return db.getAllAsync<T>(sql, params);
}

export async function first<T>(sql: string, params: SQLite.SQLiteBindValue[] = []): Promise<T | null> {
  const db = await getSqlite();
  return (await db.getFirstAsync<T>(sql, params)) ?? null;
}

/**
 * A local write happened. The sync listens to this, so a tap reaches the
 * other phones at once and not only on the slow safety timer.
 *
 * The listener gets the table names that the statement touched, so the upload
 * reads only those tables and not the whole phone.
 */
type WriteListener = (tables: string[]) => void;

const writeListeners = new Set<WriteListener>();
let quietWrites = 0;

/** Writes that the sync itself makes must not start another sync. */
const SYNC_ONLY_SQL = /sync_queue|business_settings|last_sync_at|sync_status\s*=\s*'synced'/i;

/** The table that one write statement changes. Empty when it is not clear. */
const TABLE_OF_SQL =
  /^\s*(?:insert\s+(?:or\s+\w+\s+)?into|replace\s+(?:or\s+\w+\s+)?into|update\s+(?:or\s+\w+\s+)?|delete\s+from)\s+["`[]?([A-Za-z_][A-Za-z0-9_]*)/i;

function tablesOf(sql: string): string[] {
  const found = TABLE_OF_SQL.exec(sql);
  return found ? [found[1]] : [];
}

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

/**
 * A write inside a transaction is told to the sync only after the commit.
 *
 * Without this, an upload can start while the transaction is still open. It
 * then reads the old rows, and the new order does not go up at all.
 */
let transactionDepth = 0;
let stagedTables = new Set<string>();

function tellListeners(tables: string[]): void {
  if (!tables.length) return;
  for (const listener of writeListeners) {
    try {
      listener(tables);
    } catch {
      // One listener with a problem must not stop the write.
    }
  }
}

function signalWrite(sql: string): void {
  if (quietWrites > 0) return;
  if (!/^\s*(insert|update|delete|replace)/i.test(sql)) return;
  if (SYNC_ONLY_SQL.test(sql)) return;
  const tables = tablesOf(sql);
  if (transactionDepth > 0) {
    for (const table of tables) stagedTables.add(table);
    return;
  }
  tellListeners(tables);
}

export async function run(sql: string, params: SQLite.SQLiteBindValue[] = []) {
  const db = await getSqlite();
  const result = await db.runAsync(sql, params);
  signalWrite(sql);
  return result;
}

/**
 * Runs work in a single SQLite transaction. Foreign keys are enforced because
 * all statements use the primary connection.
 */
export async function transaction<T>(work: () => Promise<T>): Promise<T> {
  const db = await getSqlite();
  let result: T | undefined;
  let failed: unknown = null;
  transactionDepth += 1;
  if (transactionDepth === 1) stagedTables = new Set();
  try {
    await db.withTransactionAsync(async () => {
      try {
        result = await work();
      } catch (error) {
        failed = error;
        throw error;
      }
    });
  } catch (error) {
    if (transactionDepth === 1) stagedTables = new Set();
    throw error;
  } finally {
    transactionDepth -= 1;
  }
  if (failed) throw failed;
  // The rows are saved now, so the sync may send them.
  if (transactionDepth === 0) {
    const tables = [...stagedTables];
    stagedTables = new Set();
    tellListeners(tables);
  }
  return result as T;
}

export function nowIso(): string {
  return new Date().toISOString();
}
