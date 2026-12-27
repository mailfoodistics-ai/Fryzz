import NetInfo from '@react-native-community/netinfo';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { getSetting } from '@/data/settings';
import { supabase } from '@/lib/supabase';
import { liveSyncMs } from '@/lib/roles';
import { cloudRowsAvailable } from '@/sync/cloudRows';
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

  useEffect(() => {
    void useSync.getState().refresh();
    const unsubscribe = NetInfo.addEventListener((state) => {
      useSync.getState().setOnline(state.isConnected === true && state.isInternetReachable !== false);
    });
    void useSync.getState().sync();
    const timer = setInterval(() => {
      const state = useSync.getState();
      if (state.online && !state.syncing) void state.sync();
    }, liveSyncMs(role));
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active') void useSync.getState().sync();
    });
    return () => {
      clearInterval(timer);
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
            timer = setTimeout(() => {
              const state = useSync.getState();
              if (state.online && !state.syncing) void state.sync();
            }, 900);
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
