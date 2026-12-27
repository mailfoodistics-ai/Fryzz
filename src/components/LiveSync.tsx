import NetInfo from '@react-native-community/netinfo';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { getSetting } from '@/data/settings';
import { supabase } from '@/lib/supabase';
import { liveSyncMs } from '@/lib/roles';
import { cloudRowsAvailable } from '@/sync/cloudRows';
import { onLocalWrite } from '@/db/client';
import { requestLivePull, requestPushSoon, stopLivePull } from '@/sync/livePull';
import { onLiveChange } from '@/sync/livePing';
import { useAuth } from '@/state/auth';
import { useSync } from '@/state/sync';

/**
 * Keeps every phone close to the cloud.
 *
 * Supabase Realtime tells this phone the moment another phone writes. The
 * live pull joins the taps of a burst and starts at most one download every
 * 3 s, so the phone stays fast and never feels stuck.
 *
 * A slow check is the fallback only: it runs when the phone is online and the
 * app is on the screen, and it covers a phone that lost the realtime socket.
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

  // A tap on this phone writes a local row. Send it at once, so the other
  // phones see it in about a second and not on the slow safety timer.
  useEffect(() => onLocalWrite(() => requestPushSoon()), []);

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
  // Every signal goes to the live pull, which joins the burst and keeps at
  // least 3 s between two downloads. The slow timer above is only the fallback.
  useEffect(() => {
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;

    const connect = async () => {
      if (!active) return;
      if (!(await cloudRowsAvailable())) {
        retry = setTimeout(() => void connect(), 10_000);
        return;
      }
      const workspaceId = await getSetting<string | null>('supabase_business_id', null);
      if (!active) return;
      if (!workspaceId) {
        // A new phone has no cloud shop yet. Try again after a sync.
        retry = setTimeout(() => void connect(), 10_000);
        return;
      }
      channel = supabase
        .channel(`cloud_rows_${workspaceId}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'cloud_rows', filter: `business_id=eq.${workspaceId}` },
          () => {
            if (!useSync.getState().online) return;
            requestLivePull();
          },
        )
        .subscribe();
    };
    void connect();

    return () => {
      active = false;
      if (retry) clearTimeout(retry);
      stopLivePull();
      channel?.unsubscribe();
    };
  }, [role]);

  return null;
}
