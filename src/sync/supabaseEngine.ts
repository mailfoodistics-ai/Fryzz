import { all, first, nowIso, run } from '@/db/client';
import { getDeviceId } from '@/data/auth';
import { pullSharedData, uploadSupabaseSnapshot, SnapshotDeferredError, SnapshotSetupError } from './supabaseSnapshot';
import type { QueueEntry } from './queue';

export type PushResult = {
  ok: boolean;
  pushed: number;
  remaining: number;
  error?: string;
  skipped?: boolean;
  deferred?: boolean;
  /** Set when the upload worked but the menu and settings did not come down. */
  pullError?: string;
};

/**
 * A full SQLite snapshot is the cloud unit of work. It only runs once all
 * orders are finished, and local records are acknowledged only after Supabase
 * confirms the complete snapshot.
 */
export async function pushPending(): Promise<PushResult> {
  const pending = await first<{ n: number }>('SELECT COUNT(*) AS n FROM sync_queue');
  const total = pending?.n ?? 0;
  try {
    const result = await uploadSupabaseSnapshot();
    // The snapshot holds every local row. Clear any queue rows left behind so the
    // uploaded work never shows again in the sync queue.
    await run('DELETE FROM sync_queue');
    const left = await first<{ n: number }>('SELECT COUNT(*) AS n FROM sync_queue');
    // After the upload, bring the other phone's menu and settings down. Both
    // phones then show the same menu and the same UPI IDs. A pull problem must
    // not fail the upload, so the error is kept in the queue log only.
    let pullError: string | undefined;
    try {
      await pullSharedData();
    } catch (error) {
      pullError = error instanceof Error ? error.message : 'Could not read the cloud menu.';
      console.warn('Shared data pull failed:', pullError);
    }
    return { ok: true, pushed: result.pushed, remaining: left?.n ?? 0, pullError };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Sync failed.';
    if (error instanceof SnapshotDeferredError) {
      return { ok: false, pushed: 0, remaining: total, skipped: true, deferred: true, error: message };
    }
    if (error instanceof SnapshotSetupError) {
      return { ok: false, pushed: 0, remaining: total, skipped: true, error: message };
    }

    const due = await all<QueueEntry>('SELECT * FROM sync_queue ORDER BY created_at');
    for (const entry of due) {
      const attempts = entry.attempts + 1;
      const delayMs = Math.min(30 * 60 * 1000, 5000 * 2 ** Math.min(attempts, 8));
      const next = new Date(Date.now() + delayMs).toISOString();
      await run('UPDATE sync_queue SET attempts = ?, next_attempt_at = ?, last_error = ?, updated_at = ? WHERE id = ?', [
        attempts,
        next,
        message,
        nowIso(),
        entry.id,
      ]);
    }
    return { ok: false, pushed: 0, remaining: total, error: message };
  }
}

export async function resetFailedBackoff(): Promise<void> {
  await run('UPDATE sync_queue SET next_attempt_at = ?, attempts = 0 WHERE last_error IS NOT NULL', [nowIso()]);
}

export async function syncStatus() {
  const pending = await first<{ n: number }>('SELECT COUNT(*) AS n FROM sync_queue');
  const failed = await first<{ n: number }>('SELECT COUNT(*) AS n FROM sync_queue WHERE last_error IS NOT NULL');
  const deviceId = await getDeviceId();
  const device = await first<{ last_sync_at: string | null }>('SELECT last_sync_at FROM devices WHERE id = ?', [deviceId]);
  const lastError = await first<{ last_error: string | null }>('SELECT last_error FROM sync_queue WHERE last_error IS NOT NULL ORDER BY updated_at DESC LIMIT 1');
  return {
    pending: pending?.n ?? 0,
    failed: failed?.n ?? 0,
    lastSyncAt: device?.last_sync_at ?? null,
    lastError: lastError?.last_error ?? null,
  };
}

export async function syncQueueDetails(limit = 50): Promise<QueueEntry[]> {
  return all<QueueEntry>('SELECT * FROM sync_queue ORDER BY created_at DESC LIMIT ?', [limit]);
}
