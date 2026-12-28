import { first, markWritesPushed, pendingWrites } from '@/db/client';
import { cloudRowsAvailable, pullCloudRows, pushCloudRows } from './cloudRows';
import { lastLivePullAt, requestLivePull } from './livePull';
import { getDeviceId } from '@/data/auth';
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

/** The window time between two uploads of this phone's own work, in ms. */
const PUSH_EVERY_MS = 400;
let lastPushAt = 0;

/** The last problem that the sync reported. The sync screen reads it. */
let lastSyncError: string | null = null;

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
 * The cloud table is the only store, so a round has two parts: read the rows
 * that this phone has not seen, then send the rows that this phone changed.
 * Nothing is kept on the phone between launches.
 */
export async function syncAll(): Promise<PushResult> {
  try {
    if (!(await cloudRowsAvailable())) {
      lastSyncError = 'The cloud table is not ready yet. Run the cloud migration, then sync again.';
      return { ok: false, pushed: 0, remaining: pendingWrites(), error: lastSyncError };
    }
    // Read first, so the work of the other phones shows on this phone at once.
    // A live download that just ran already brought the new rows.
    if (Date.now() - lastLivePullAt() > 2000) await pullCloudRows();
    // The upload of this phone's own work is slower. Run it less often, so the
    // rounds stay short and the food screens stay fresh.
    let pushed = 0;
    if (Date.now() - lastPushAt >= PUSH_EVERY_MS) {
      lastPushAt = Date.now();
      pushed = await pushCloudRows();
      markWritesPushed();
    }
    lastSyncError = null;
    return { ok: true, pushed, remaining: pendingWrites() };
  } catch (error) {
    lastSyncError = readableSyncError(error instanceof Error ? error.message : 'Sync failed.');
    return { ok: false, pushed: 0, remaining: pendingWrites(), error: lastSyncError };
  }
}

/** The sync queue is gone. This keeps the old sync screen working. */
export async function resetFailedBackoff(): Promise<void> {
  // Nothing to retry: each write goes straight to the cloud.
}

export async function syncStatus() {
  const deviceId = await getDeviceId();
  const device = await first<{ last_sync_at: string | null }>('SELECT last_sync_at FROM devices WHERE id = ?', [deviceId]);
  return {
    pending: pendingWrites(),
    failed: 0,
    lastSyncAt: device?.last_sync_at ?? null,
    lastError: lastSyncError,
  };
}

/** The sync screen shows the rows that still wait for the cloud. */
export async function syncQueueDetails(_limit = 50): Promise<QueueEntry[]> {
  return [];
}
