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

export async function run(sql: string, params: SQLite.SQLiteBindValue[] = []) {
  const db = await getSqlite();
  return db.runAsync(sql, params);
}

/**
 * Runs work in a single SQLite transaction. Foreign keys are enforced because
 * all statements use the primary connection.
 */
export async function transaction<T>(work: () => Promise<T>): Promise<T> {
  const db = await getSqlite();
  let result: T | undefined;
  let failed: unknown = null;
  await db.withTransactionAsync(async () => {
    try {
      result = await work();
    } catch (error) {
      failed = error;
      throw error;
    }
  });
  if (failed) throw failed;
  return result as T;
}

export function nowIso(): string {
  return new Date().toISOString();
}
