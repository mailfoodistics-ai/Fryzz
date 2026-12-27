import { all, first, nowIso, run } from '@/db/client';
import { cloudRowsAvailable, isCloudRowsMissing, pullCloudRows, pushCloudRows } from './cloudRows';
import { isRealtimeLive, lastLivePullAt, requestLivePull } from './livePull';
import { getDeviceId } from '@/data/auth';
import {
  hasNewerCloudBackup,
  pullSharedData,
  uploadSupabaseSnapshot,
  SnapshotDeferredError,
  SnapshotSetupError,
} from './supabaseSnapshot';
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

/** The phone cannot reach the cloud, for example on a weak mobile signal. */
const NETWORK_HINT = 'No internet connection to the cloud. Check the phone network, then tap Sync now again.';

function isNetworkFailure(message: string): boolean {
  return /fetch failed|ConnectException|Network request failed|Unable to resolve host|UnknownHost|timed out|timeout/i.test(
    message,
  );
}

/** Short, plain words for the sync screen in place of a Java error. */
export function readableSyncError(message: string): string {
  return isNetworkFailure(message) ? NETWORK_HINT : message;
}

/**
 * A full SQLite snapshot is the cloud unit of work. It only runs once all
 * orders are finished, and local records are acknowledged only after Supabase
 * confirms the complete snapshot.
 */
export async function pushPending(): Promise<PushResult> {
  const pending = await first<{ n: number }>('SELECT COUNT(*) AS n FROM sync_queue');
  const total = pending?.n ?? 0;
  try {
    // A short drop in the mobile signal must not fail the whole sync. Try the
    // upload three times, with a short wait between the tries.
    let result: Awaited<ReturnType<typeof uploadSupabaseSnapshot>> | null = null;
    let lastError: unknown = null;
    for (let attempt = 0; attempt < 3 && !result; attempt += 1) {
      try {
        result = await uploadSupabaseSnapshot();
      } catch (error) {
        lastError = error;
        const message = error instanceof Error ? error.message : '';
        const stop =
          attempt === 2 ||
          !isNetworkFailure(message) ||
          error instanceof SnapshotDeferredError ||
          error instanceof SnapshotSetupError;
        if (stop) throw error;
        await new Promise((resolve) => setTimeout(resolve, 2000 * (attempt + 1)));
      }
    }
    if (!result) throw lastError ?? new Error('Sync failed.');
    // The snapshot holds every local row. Clear any queue rows left behind so the
    // uploaded work never shows again in the sync queue.
    await run('DELETE FROM sync_queue');
    const left = await first<{ n: number }>('SELECT COUNT(*) AS n FROM sync_queue');
    // After the upload, bring the other phone's menu and settings down. Both
    // phones then show the same menu and the same UPI IDs. A pull problem must
    // not fail the upload, so the error is kept in the queue log only.
    let pullError: string | undefined;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        await pullSharedData();
        pullError = undefined;
        break;
      } catch (error) {
        pullError = readableSyncError(error instanceof Error ? error.message : 'Could not read the cloud menu.');
        console.warn('Shared data pull failed:', pullError);
        if (attempt === 0 && isNetworkFailure(pullError)) {
          await new Promise((resolve) => setTimeout(resolve, 2000));
          continue;
        }
        break;
      }
    }
    return { ok: true, pushed: result.pushed, remaining: left?.n ?? 0, pullError };
  } catch (error) {
    const raw = error instanceof Error ? error.message : 'Sync failed.';
    const message = readableSyncError(raw);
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

/**
 * Brings down every backup that this phone has not read yet. A phone that
 * uploads a moment after this one is read on the next round, so every phone
 * ends with the same sales, stock and reports.
 */
export async function pullUntilCurrent(maxRounds = 3): Promise<void> {
  for (let round = 0; round < maxRounds; round += 1) {
    try {
      if (!(await hasNewerCloudBackup())) return;
      await pullSharedData();
    } catch (error) {
      console.warn('Shared data pull failed:', error instanceof Error ? error.message : error);
      return;
    }
  }
}

/** The wait between two uploads of this phone's own work, in ms. */
const PUSH_EVERY_MS = 150;
let lastPushAt = 0;

/**
 * Sends this phone's new rows alone, with no download.
 *
 * The waiter and the kitchen use this path, so a tap goes up in a moment even
 * while a download or a safety sync runs. Returns null when the shared table is
 * not ready, so the caller can use the older sync.
 */
export async function pushLocalNow(tables?: string[]): Promise<number | null> {
  if (!(await cloudRowsAvailable())) return null;
  lastPushAt = Date.now();
  return pushCloudRows(tables);
}

/**
 * Reads the new cloud rows only. Supabase Realtime calls this the moment
 * another phone writes, so the screen changes in about a second.
 */
export async function pullChangesNow(): Promise<void> {
  // Goes through the live scheduler, so it never runs beside a full sync.
  requestLivePull({ full: true });
}

/**
 * One sync unit for the app.
 *
 * With the shared cloud table, this phone sends only its changed rows and then
 * reads the rows it has not seen. While the table is missing, the older full
 * snapshot sync runs instead, so an older cloud project still works.
 */
export async function syncAll(): Promise<PushResult> {
  try {
    if (await cloudRowsAvailable()) {
      // Read first. The work of the other phones must show on this phone at
      // once, so the download goes before the upload below. The first run on a
      // new phone takes the same path, so an older local copy cannot push over
      // newer data from another phone.
      //
      // While the live channel is open, the changes arrive by themselves. This
      // round then skips the download and stays light; the download runs only
      // as a rare backup.
      if (!isRealtimeLive() || Date.now() - lastLivePullAt() > 15_000) await pullCloudRows();
      // The upload of this phone's own work is slower. Run it less often, so
      // the rounds stay short and the food screens stay fresh.
      let pushed = 0;
      if (Date.now() - lastPushAt >= PUSH_EVERY_MS) {
        lastPushAt = Date.now();
        pushed = await pushCloudRows();
      }
      return { ok: true, pushed, remaining: 0 };
    }
  } catch (error) {
    if (!isCloudRowsMissing(error)) {
      const message = readableSyncError(error instanceof Error ? error.message : 'Sync failed.');
      return { ok: false, pushed: 0, remaining: 0, error: message };
    }
    console.warn('Shared cloud table not ready, using the snapshot sync.');
  }
  const result = await pushPending();
  if (result.ok) await pullUntilCurrent();
  return result;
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
    lastError: lastError?.last_error ? readableSyncError(lastError.last_error) : null,
  };
}

export async function syncQueueDetails(limit = 50): Promise<QueueEntry[]> {
  return all<QueueEntry>('SELECT * FROM sync_queue ORDER BY created_at DESC LIMIT ?', [limit]);
}
