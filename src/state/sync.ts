import { create } from 'zustand';
import { syncAll, syncStatus, type PushResult } from '@/sync/supabaseEngine';

type SyncState = {
  online: boolean;
  /** The live connection to the cloud rows: off, connecting, live or retry. */
  realtime: 'off' | 'connecting' | 'live' | 'retry';
  syncing: boolean;
  /** True when a sync request arrived while another sync was running. */
  syncAgain: boolean;
  pending: number;
  failed: number;
  lastSyncAt: string | null;
  lastError: string | null;
  deferred: boolean;
  setOnline: (online: boolean) => void;
  setRealtime: (realtime: SyncState['realtime']) => void;
  refresh: () => Promise<void>;
  /** One sync entry point for auto and manual sync. Runs never overlap. */
  sync: () => Promise<void>;
};

export const useSync = create<SyncState>()((set, get) => ({
  online: true,
  realtime: 'off',
  syncing: false,
  syncAgain: false,
  pending: 0,
  failed: 0,
  lastSyncAt: null,
  lastError: null,
  deferred: false,
  setOnline: (online) => {
    set({ online });
    if (online && !get().syncing) void get().sync();
  },
  setRealtime: (realtime) => set({ realtime }),
  refresh: async () => {
    const status = await syncStatus();
    set({ pending: status.pending, failed: status.failed, lastSyncAt: status.lastSyncAt, lastError: status.lastError });
  },
  sync: async () => {
    if (!get().online) return;
    if (get().syncing) {
      // A sync is running. Ask it to run one more round when it finishes.
      set({ syncAgain: true });
      return;
    }
    set({ syncing: true });
    try {
      for (;;) {
        set({ syncAgain: false });
        // A sync must never hang the app. If it takes too long, stop it and
        // show the error instead of spinning forever.
        const result = await Promise.race([
          syncAll(),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Sync took too long. Check your internet and try again.')), 15_000),
          ),
        ]).catch((error) => ({
          ok: false,
          pushed: 0,
          remaining: 0,
          error: error instanceof Error ? error.message : 'Sync failed.',
        })) as PushResult;
        const status = await syncStatus();
        set({
          pending: status.pending,
          failed: status.failed,
          lastSyncAt: status.lastSyncAt,
          lastError: result.ok ? null : result.deferred ? null : (result.error ?? status.lastError),
          deferred: result.deferred ?? false,
        });
        // Another request came in while this round was running. Check again and go.
        if (!get().syncAgain) break;
      }
    } catch (error) {
      set({ lastError: error instanceof Error ? error.message : 'Sync failed.' });
    } finally {
      set({ syncing: false });
    }
    // Close the small gap between the last check and clearing the running flag.
    if (get().syncAgain) {
      set({ syncAgain: false });
      void get().sync();
    }
  },
}));
