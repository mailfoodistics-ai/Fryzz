import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { all, getSqlite, nowIso, run, transaction } from '@/db/client';
import { shareBackupFile } from '@/lib/exports';

/** Tables included in a full business backup, in restore order. */
export const BACKUP_TABLES = [
  'businesses',
  'business_settings',
  'gst_settings',
  'roles',
  'users',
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
  'orders',
  'order_items',
  'order_events',
  'order_item_additions',
  'payments',
  'invoices',
  'inventory_movements',
  'purchases',
  'purchase_items',
  'expense_categories',
  'expenses',
  'employees',
  'attendance',
  'salary_records',
  'forecasts',
  'audit_logs',
  'token_reservations',
  'order_drafts',
  'print_jobs',
];

export type BackupFile = {
  format: 'fryz-backup';
  version: number;
  createdAt: string;
  tables: Record<string, Record<string, unknown>[]>;
};

export async function createBackup(): Promise<{ json: string; fileUri: string; tables: number; rows: number }> {
  const tables: Record<string, Record<string, unknown>[]> = {};
  let rows = 0;
  for (const table of BACKUP_TABLES) {
    const data = await all<Record<string, unknown>>(`SELECT * FROM ${table}`);
    tables[table] = data;
    rows += data.length;
  }
  const payload: BackupFile = { format: 'fryz-backup', version: 1, createdAt: nowIso(), tables };
  const json = JSON.stringify(payload);
  const stamp = nowIso().slice(0, 19).replace(/[:T]/g, '-');
  const fileUri = await shareBackupFile(`fryz-backup-${stamp}.json`, json);
  return { json, fileUri, tables: Object.keys(tables).length, rows };
}

export async function restoreBackup(json: string): Promise<{ tables: number; rows: number }> {
  let parsed: BackupFile;
  try {
    parsed = JSON.parse(json) as BackupFile;
  } catch {
    throw new Error('This file is not a valid FRYZ backup.');
  }
  if (parsed.format !== 'fryz-backup') throw new Error('This file is not a valid FRYZ backup.');

  const db = await getSqlite();
  let restoredRows = 0;
  await transaction(async () => {
    await db.execAsync('PRAGMA foreign_keys = OFF;');
    for (const table of [...BACKUP_TABLES].reverse()) {
      await run(`DELETE FROM ${table}`);
    }
    let rows = 0;
    for (const table of BACKUP_TABLES) {
      const records = parsed.tables[table] ?? [];
      for (const record of records) {
        const keys = Object.keys(record);
        if (!keys.length) continue;
        const placeholders = keys.map(() => '?').join(',');
        await run(
          `INSERT OR REPLACE INTO ${table} (${keys.join(',')}) VALUES (${placeholders})`,
          keys.map((key) => {
            const value = record[key];
            if (value === null || value === undefined) return null;
            if (typeof value === 'boolean') return value ? 1 : 0;
            return value as string | number;
          }),
        );
        rows += 1;
      }
    }
    await db.execAsync('PRAGMA foreign_keys = ON;');
    restoredRows = rows;
  });

  // The restore replaced business_settings. Keep the one-time clear marked as
  // done, so the next app open cannot clear the data we just restored.
  const { markDataResetDone } = await import('@/db/reset');
  await markDataResetDone();

  return { tables: BACKUP_TABLES.length, rows: restoredRows };
}

export async function pickBackupFile(): Promise<string | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: 'application/json', copyToCacheDirectory: true });
  if (result.canceled || !result.assets?.[0]) return null;
  return FileSystem.readAsStringAsync(result.assets[0].uri);
}
