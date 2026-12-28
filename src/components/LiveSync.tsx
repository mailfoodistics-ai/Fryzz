import { first, nowIso, onLocalWrite, run } from '@/db/client';
import NetInfo from '@react-native-community/netinfo';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { effectivePermissions, type UserRow } from '@/data/auth';
import { readCloudRole } from '@/data/staffRoles';
import { getSetting } from '@/data/settings';
import { supabase } from '@/lib/supabase';
import { homeForRole, liveSyncMs } from '@/lib/roles';
import { cloudRowsAvailable, type CloudKey } from '@/sync/cloudRows';
import { requestLivePull, requestPushSoon, stopLivePull } from '@/sync/livePull';
import { onLiveChange } from '@/sync/livePing';
import { useAuth } from '@/state/auth';
import { useSync } from '@/state/sync';

/** The list screens that show orders. They read again after an order change. */
const ORDER_LISTS = [
  'liveTokens',
  'billTokens',
  'serveTokens',
  'kitchenBoard',
  'kitchenDemand',
  'activeOrders',
  'orders',
  'staffHistory',
  'waiterRecentBills',
  'portionProgress',
  'pendingSync',
];

/** Tables that carry order work. They come live, one row at a time. */
const ORDER_TABLES = new Set([
  'orders',
  'order_items',
  'payments',
  'order_events',
  'order_item_additions',
  'kitchen_item_status',
  'kitchen_batches',
  'kitchen_portions',
  'invoices',
]);

/**
 * Keeps every phone close to the cloud.
 *
 * Supabase Realtime sends one event for each changed cloud row. The phone
 * reads only that row, then reads only the screen data for that order. A tap
 * shows on the other phones in about a second.
 *
 * The slow timer is a backup only. It runs when the phone is online and the
 * app is on the screen, and it covers a phone that lost the realtime socket.
 */
export function LiveSync() {
  const queryClient = useQueryClient();
  const router = useRouter();
  const syncing = useSync((state) => state.syncing);
  const role = useAuth((state) => state.user?.role);

  // The sync writes new rows into SQLite. The screens must read them again.
  useEffect(() => {
    if (!syncing) void queryClient.invalidateQueries();
  }, [syncing, queryClient]);

  // New rows came down. When the signal names the orders, read only those.
  useEffect(
    () =>
      onLiveChange((orderIds) => {
        if (!orderIds || !orderIds.length) {
          void queryClient.invalidateQueries();
          return;
        }
        for (const id of orderIds) {
          void queryClient.invalidateQueries({ queryKey: ['order', id] });
          void queryClient.invalidateQueries({ queryKey: ['order-items', id] });
          void queryClient.invalidateQueries({ queryKey: ['order-payments', id] });
          void queryClient.invalidateQueries({ queryKey: ['kitchenProgress', id] });
          void queryClient.invalidateQueries({ queryKey: ['token', id] });
        }
        // The lists count and order the tokens, so they read again too.
        for (const key of ORDER_LISTS) {
          void queryClient.invalidateQueries({ queryKey: [key] });
        }
      }),
    [queryClient],
  );

  // A tap on this phone writes a local row. Send it at once, so the other
  // phones see it in about a second and not on the slow safety timer.
  useEffect(() => onLocalWrite(() => requestPushSoon()), []);

  // The owner can change a role while this phone is open. Read this phone's
  // own staff row again, take the new role, and open its dashboard at once.
  // The person does not sign out and in again.
  useEffect(() => {
    let busy = false;
    const takeRole = async () => {
      const me = useAuth.getState().user;
      if (!me || busy) return;
      busy = true;
      try {
        // The role next to the login wins. The local staff row is the backup.
        const cloudRole = me.email ? await readCloudRole(me.email) : null;
        const row = cloudRole
          ? null
          : await first<Pick<UserRow, 'id' | 'role'>>('SELECT id, role FROM users WHERE id = ? AND active = 1', [me.id]);
        const wanted = cloudRole ?? row?.role ?? null;
        if (!wanted || wanted === me.role) return;
        const permissions = await effectivePermissions(me.id, wanted);
        await run('UPDATE users SET role = ?, updated_at = ? WHERE id = ?', [wanted, nowIso(), me.id]).catch(
          () => undefined,
        );
        useAuth.getState().setUser({ ...me, role: wanted, permissions });
        void queryClient.invalidateQueries();
        router.replace(homeForRole(wanted) as never);
      } catch {
        // Offline. The next check reads the role again.
      } finally {
        busy = false;
      }
    };
    void takeRole();
    const stop = onLiveChange(() => {
      void takeRole();
    });
    // The role row is small and the table is quiet, so a slow check is enough.
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void takeRole();
    }, 20_000);
    return () => {
      stop();
      clearInterval(timer);
    };
  }, [queryClient, router]);

  useEffect(() => {
    void useSync.getState().refresh();
    const unsubscribe = NetInfo.addEventListener((state) => {
      const online = state.isConnected === true && state.isInternetReachable !== false;
      const was = useSync.getState().online;
      useSync.getState().setOnline(online);
      // The internet is back. Read what this phone missed while offline.
      if (online && !was) requestLivePull({ full: true });
    });
    void useSync.getState().sync();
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
      if (next !== 'active') return;
      void useSync.getState().sync();
      // A phone in the pocket can miss events. Read the missed rows now.
      requestLivePull({ full: true });
    });
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      unsubscribe();
      appState.remove();
    };
  }, [role]);

  // The realtime channel. It tells this phone about each changed row, and it
  // connects again by itself after a network problem, a sleep or a restart.
  useEffect(() => {
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let retry: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;
    let hadConnection = false;
    const seen = new Map<string, number>();
    const setRealtime = useSync.getState().setRealtime;

    const scheduleConnect = (delay: number) => {
      if (!active) return;
      if (retry) clearTimeout(retry);
      setRealtime('retry');
      retry = setTimeout(() => void connect(), delay);
    };

    const onEvent = (payload: { new?: unknown; old?: unknown }) => {
      if (!useSync.getState().online) return;
      const row = (payload.new ?? payload.old ?? {}) as {
        table_name?: string;
        row_id?: string;
        data?: Record<string, unknown>;
        deleted?: boolean;
        updated_at?: string;
      };
      const table = String(row.table_name ?? '');
      const rowId = String(row.row_id ?? '');
      if (!table || !rowId) {
        requestLivePull({ full: true });
        return;
      }
      // The same event can arrive twice after a reconnect. Do the work once.
      const stamp = `${table}|${rowId}|${String(row.updated_at ?? '')}`;
      const now = Date.now();
      for (const [key, at] of seen) if (now - at > 15_000) seen.delete(key);
      if (seen.has(stamp)) return;
      seen.set(stamp, now);

      const data = row.data ?? {};
      const orderId =
        data.order_id !== undefined && data.order_id !== null
          ? String(data.order_id)
          : table === 'orders'
            ? String(data.id ?? rowId)
            : undefined;

      if (row.deleted || !ORDER_TABLES.has(table)) {
        // A removed row, or a menu/setting row. Read the new rows normally.
        requestLivePull({ full: true });
        return;
      }
      const keys: CloudKey[] = [{ table, rowId }];
      requestLivePull({ keys, orderIds: orderId ? [orderId] : [] });
    };

    const connect = async () => {
      if (!active) return;
      setRealtime('connecting');
      if (!(await cloudRowsAvailable())) {
        scheduleConnect(10_000);
        return;
      }
      const workspaceId = await getSetting<string | null>('supabase_business_id', null);
      if (!active) return;
      if (!workspaceId) {
        // A new phone has no cloud shop yet. Try again after a sync.
        scheduleConnect(10_000);
        return;
      }
      channel = supabase
        .channel(`cloud_rows_${workspaceId}`, { config: { broadcast: { self: false } } })
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'cloud_rows', filter: `business_id=eq.${workspaceId}` },
          onEvent,
        )
        .subscribe((status, error) => {
          if (!active) return;
          if (status === 'SUBSCRIBED') {
            attempt = 0;
            setRealtime('live');
            // The socket was down for a time. Read the rows that came in then.
            if (hadConnection) requestLivePull({ full: true });
            hadConnection = true;
            return;
          }
          if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            setRealtime('retry');
            console.warn('Realtime is down:', status, error?.message ?? '');
            channel?.unsubscribe();
            channel = null;
            attempt += 1;
            // 1 s, 2 s, 4 s, then every 8 s. A phone in a pocket waits longer.
            scheduleConnect(Math.min(8000, 1000 * 2 ** Math.min(attempt - 1, 3)));
          }
        });
    };
    void connect();

    return () => {
      active = false;
      if (retry) clearTimeout(retry);
      stopLivePull();
      setRealtime('off');
      channel?.unsubscribe();
    };
  }, [role]);

  return null;
}
