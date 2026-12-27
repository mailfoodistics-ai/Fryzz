/**
 * The one place that asks for a live download.
 *
 * Supabase Realtime sends one event for each changed cloud row. The events of
 * one tap come in a burst: an order, its items and its status rows. This
 * scheduler joins the burst and then reads only those rows, so a change shows
 * on the other phones in about a second.
 *
 * Rules:
 * - One event waits a moment (150 ms), so a burst becomes one download.
 * - Two downloads never start less than 1 s apart. This keeps Realtime usage
 *   low when many people tap together and keeps the phone fast.
 * - A signal that comes during a download is never lost. It runs as soon as
 *   the running download ends and the gap is full.
 * - With no row detail (a deleted row, or a reconnect after missed time) the
 *   scheduler runs a full catch-up download of the changed rows only.
 */
import { fetchCloudRowsByKeys, pullCloudRows, type CloudKey } from './cloudRows';

/** The wait after the first signal. Joins a burst of writes. */
export const LIVE_BUNDLE_MS = 60;

/** The least time between the start of two downloads. */
export const LIVE_MIN_GAP_MS = 200;

export type LiveChange = {
  keys?: CloudKey[];
  orderIds?: string[];
  /** True when the exact rows are unknown. Read everything that is new. */
  full?: boolean;
};

let running = false;
let pending = false;
let lastStartAt = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

let pendingKeys = new Map<string, CloudKey>();
let pendingOrders = new Set<string>();
let pendingFull = false;

/** True while a live download runs. */
export function livePullRunning(): boolean {
  return running;
}

/** The time of the last live download, in ms. 0 when none ran yet. */
export function lastLivePullAt(): number {
  return lastStartAt;
}

/** Asks for a live download. Safe to call many times. */
export function requestLivePull(change: LiveChange = { full: true }): void {
  if (change.full || !change.keys?.length) {
    pendingFull = true;
  } else {
    for (const key of change.keys) pendingKeys.set(`${key.table}|${key.rowId}`, key);
  }
  for (const id of change.orderIds ?? []) pendingOrders.add(id);

  if (timer) clearTimeout(timer);
  const wait = lastStartAt ? Math.max(LIVE_BUNDLE_MS, lastStartAt + LIVE_MIN_GAP_MS - Date.now()) : LIVE_BUNDLE_MS;
  timer = setTimeout(() => {
    timer = null;
    void runOnce();
  }, Math.max(0, wait));
}

async function runOnce(): Promise<void> {
  if (running) {
    // The signal came during a download. Run again when that download ends.
    pending = true;
    return;
  }
  const gap = lastStartAt + LIVE_MIN_GAP_MS - Date.now();
  if (gap > 0) {
    // The gap is not full yet. Keep the signal, run after the gap.
    pending = true;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void runOnce();
    }, gap);
    return;
  }

  // Take the work now. A signal during the download starts a new set.
  const keys = [...pendingKeys.values()];
  const orders = [...pendingOrders];
  const full = pendingFull;
  pendingKeys = new Map();
  pendingOrders = new Set();
  pendingFull = false;

  running = true;
  pending = false;
  lastStartAt = Date.now();
  try {
    if (full || !keys.length) {
      await pullCloudRows();
    } else {
      await fetchCloudRowsByKeys(keys, orders);
    }
  } catch (error) {
    console.warn('Live pull failed:', error instanceof Error ? error.message : error);
  } finally {
    running = false;
    // A change landed while this download ran. Read it now, after the gap.
    if (pending) {
      const next: LiveChange = {};
      if (pendingFull) next.full = true;
      if (pendingKeys.size) next.keys = [...pendingKeys.values()];
      if (pendingOrders.size) next.orderIds = [...pendingOrders];
      pendingKeys = new Map();
      pendingOrders = new Set();
      pendingFull = false;
      requestLivePull(next);
    }
  }
}

/** The wait after a local write before the phone sends it. */
export const PUSH_BUNDLE_MS = 50;

let pushTimer: ReturnType<typeof setTimeout> | null = null;
let pendingPushTables = new Set<string>();

/** True while the realtime channel is open. The safety sync checks it. */
let realtimeLive = false;

export function setRealtimeLive(live: boolean): void {
  realtimeLive = live;
}

export function isRealtimeLive(): boolean {
  return realtimeLive;
}

/**
 * Asks for an upload soon after a tap on this phone.
 *
 * Many taps in a row join into one upload. Without this, the phone waited for
 * the slow safety sync, so the kitchen saw the order up to 30 s late.
 */
export function requestPushSoon(tables?: string[]): void {
  for (const table of tables ?? []) pendingPushTables.add(table);
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = null;
    void pushNow();
  }, PUSH_BUNDLE_MS);
}

/**
 * Sends this phone's new rows now, without a download first.
 *
 * The order work must reach the kitchen at once. This path only uploads, so a
 * slow download or a running safety sync never holds it back.
 */
async function pushNow(): Promise<void> {
  const tables = [...pendingPushTables];
  pendingPushTables = new Set();
  try {
    // Loaded here, so this file and the sync state do not import each other.
    const { useSync } = await import('@/state/sync');
    if (!useSync.getState().online) return;
    const { pushLocalNow } = await import('./supabaseEngine');
    const pushed = await pushLocalNow(tables.length ? tables : undefined);
    if (pushed === null) {
      // The shared table is not ready. Use the older sync instead.
      await useSync.getState().sync();
      return;
    }
    void useSync.getState().refresh();
  } catch (error) {
    console.warn('Fast upload failed:', error instanceof Error ? error.message : error);
    // The table may be missing or the network may be down. Try the full sync.
    try {
      const { useSync } = await import('@/state/sync');
      await useSync.getState().sync();
    } catch {
      // The safety sync reads the same error again.
    }
  }
}

/** Clears the timers. Used when the screen goes away. */
export function stopLivePull(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  pending = false;
  pendingKeys = new Map();
  pendingOrders = new Set();
  pendingFull = false;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = null;
  pendingPushTables = new Set();
}
