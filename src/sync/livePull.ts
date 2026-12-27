/**
 * The one place that asks for a live download.
 *
 * Supabase Realtime sends a signal when another phone writes. The signals come
 * in bursts: one order writes many rows. This scheduler joins the burst into
 * one download.
 *
 * Rules:
 * - A signal waits a moment (250 ms), so a click reaches the other phone fast.
 * - Two downloads never start less than 3 s apart. This keeps the cloud light
 *   and the screens smooth when many people tap together.
 * - A signal that comes during a download is never lost. It runs as soon as
 *   the running download ends and the 3 s gap is full. Before this, such a
 *   signal was dropped and the phone felt stuck.
 */
import { pullCloudRows } from './cloudRows';

/** The wait after the first signal. Joins a burst of writes. */
export const LIVE_BUNDLE_MS = 250;

/** The least time between the start of two downloads. */
export const LIVE_MIN_GAP_MS = 3000;

let running = false;
let pending = false;
let lastStartAt = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

/** True while a live download runs. */
export function livePullRunning(): boolean {
  return running;
}

/** Asks for a live download. Safe to call many times. */
export function requestLivePull(): void {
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
    // The 3 s gap is not full yet. Keep the signal, run after the gap.
    pending = true;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void runOnce();
    }, gap);
    return;
  }
  running = true;
  pending = false;
  lastStartAt = Date.now();
  try {
    await pullCloudRows();
  } catch (error) {
    console.warn('Live pull failed:', error instanceof Error ? error.message : error);
  } finally {
    running = false;
    // A change landed while this download ran. Read it now, after the gap.
    if (pending) requestLivePull();
  }
}

/** The wait after a local write before the phone sends it. */
export const PUSH_BUNDLE_MS = 400;

let pushTimer: ReturnType<typeof setTimeout> | null = null;

/**
 * Asks for an upload soon after a tap on this phone.
 *
 * Many taps in a row join into one upload. Without this, the phone waited for
 * the slow safety sync, so the kitchen saw the order up to 30 s late.
 */
export function requestPushSoon(): void {
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = null;
    void pushNow();
  }, PUSH_BUNDLE_MS);
}

async function pushNow(): Promise<void> {
  try {
    // Loaded here, so this file and the sync state do not import each other.
    const { useSync } = await import('@/state/sync');
    const state = useSync.getState();
    if (!state.online) return;
    await state.sync();
  } catch (error) {
    console.warn('Fast upload failed:', error instanceof Error ? error.message : error);
  }
}

/** Clears the timers. Used when the screen goes away. */
export function stopLivePull(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  pending = false;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = null;
}
