import NetInfo from '@react-native-community/netinfo';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { liveSyncMs } from '@/lib/roles';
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

  return null;
}
