import NetInfo from '@react-native-community/netinfo';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { getSetting } from '@/data/settings';
import { supabase } from '@/lib/supabase';
import { liveSyncMs } from '@/lib/roles';
import { cloudRowsAvailable } from '@/sync/cloudRows';
import { onLiveChange } from '@/sync/livePing';
import { pullChangesNow } from '@/sync/supabaseEngine';
import { useAuth } from '@/state/auth';
import { useSync } from '@/state/sync';

/**
 * Keeps every phone close to the cloud.
 *
 * The phone uploads its own copy and reads the other phones' copies on a short
 * timer: 6 seconds for the waiter and kitchen phones, 12 seconds for the owner
 * and manager. Each round is skipped when nothing changed, so it stays light.
 * Offline, the local SQLite data keeps working and the next round sends it.
 */
export function LiveSync() {
  const queryClient = useQueryClient();
  const syncing = useSync((state) => state.syncing);
  const role = useAuth((state) => state.user?.role);

  // The sync writes new rows into SQLite. The screens must read them again.
  useEffect(() => {
    if (!syncing) void queryClient.invalidateQueries();
  }, [syncing, queryClient]);

  // New rows can land in the middle of a sync. Read the screens again at once,
  // so the waiter sees the kitchen tap without waiting for the upload.
  useEffect(() => onLiveChange(() => void queryClient.invalidateQueries()), [queryClient]);

  useEffect(() => {
    void useSync.getState().refresh();
    const unsubscribe = NetInfo.addEventListener((state) => {
      useSync.getState().setOnline(state.isConnected === true && state.isInternetReachable !== false);
    });
    void useSync.getState().sync();
    // No fast timer. Supabase Realtime brings every change by itself. This
    // slow check only covers a phone that lost the realtime socket, and it
    // runs only when the phone is online and the app is on the screen.
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const every = liveSyncMs(role);
    const tick = () => {
      if (stopped) return;
      timer = setTimeout(tick, every);
      const state = useSync.getState();
      if (!state.online || state.syncing) return;
      if (AppState.currentState !== 'active') return;
      void state.sync();
    };
    timer = setTimeout(tick, every);
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active') void useSync.getState().sync();
    });
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      unsubscribe();
      appState.remove();
    };
  }, [role]);

  // Supabase Realtime tells this phone the moment another phone writes a row.
  // A short wait joins a burst of writes into one sync, and the timer above is
  // the fallback for a dropped socket.
  useEffect(() => {
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    void (async () => {
      if (!(await cloudRowsAvailable())) return;
      const workspaceId = await getSetting<string | null>('supabase_business_id', null);
      if (!active || !workspaceId) return;
      channel = supabase
        .channel(`cloud_rows_${workspaceId}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'cloud_rows', filter: `business_id=eq.${workspaceId}` },
          () => {
            if (timer) clearTimeout(timer);
            // A short wait joins a burst of writes into one download.
            timer = setTimeout(() => {
              if (!useSync.getState().online) return;
              // Read the changed rows straight away. A full sync, with the
              // upload, runs on the timer and must not hold this back.
              void pullChangesNow();
            }, 120);
          },
        )
        .subscribe();
    })();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
      channel?.unsubscribe();
    };
  }, [role]);

  return null;
}
