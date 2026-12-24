import { Ionicons } from '@expo/vector-icons';
import NetInfo from '@react-native-community/netinfo';
import { useQueryClient } from '@tanstack/react-query';
import { Redirect, Slot, Tabs, usePathname, useRouter } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Pop } from '@/components/motion';
import { useUpdateCheck } from '@/data/useUpdateCheck';
import { getSetting, setSetting } from '@/data/settings';
import { hasNewerCloudBackup, pullSharedData, sharedPullDue } from '@/sync/supabaseSnapshot';
import { useSync } from '@/state/sync';
import { useAuth } from '@/state/auth';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/**
 * Main navigation follows the daily cart workflow:
 * Home -> Billing -> Live Orders -> Kitchen -> More.
 * History and Inventory live inside More (and are linked from Home).
 */
const TABS: { name: string; title: string; icon: IconName; activeIcon: IconName }[] = [
  { name: 'home', title: 'Home', icon: 'home-outline', activeIcon: 'home' },
  { name: 'billing', title: 'Billing', icon: 'add-circle-outline', activeIcon: 'add-circle' },
  { name: 'orders', title: 'Live', icon: 'receipt-outline', activeIcon: 'receipt' },
  { name: 'kitchen', title: 'Kitchen', icon: 'flame-outline', activeIcon: 'flame' },
  { name: 'more', title: 'More', icon: 'menu-outline', activeIcon: 'menu' },
];

const HIDDEN_ROUTES = [
  'history',
  'inventory',
  'expenses',
  'purchases',
  'suppliers',
  'employees',
  'customers',
  'menu',
  'recipes',
  'dashboard',
  'analytics',
  'reports',
  'settings',
  'business',
  'gst',
  'printer',
  'receipt-settings',
  'permissions',
  'staff',
  'devices',
  'audit',
  'sync',
  'updates',
  'backup',
  'order/[id]',
  'recipe/[id]',
  'employee/[id]',
];

/** Auto sync runs once a day, at or after 05:00, and only when something is waiting. */
const AUTO_SYNC_HOUR = 5;
const AUTO_SYNC_CHECK_MS = 5 * 60 * 1000;

function SyncBridge() {
  const setOnline = useSync((state) => state.setOnline);
  const refresh = useSync((state) => state.refresh);
  const sync = useSync((state) => state.sync);
  const syncing = useSync((state) => state.syncing);
  const queryClient = useQueryClient();

  // Every screen reads the database. After a sync writes new menu rows or new
  // settings, the screens must read them again to show the good numbers.
  useEffect(() => {
    if (!syncing) void queryClient.invalidateQueries();
  }, [syncing, queryClient]);

  useEffect(() => {
    void refresh();
    const unsubscribe = NetInfo.addEventListener((state) => {
      const online = state.isConnected === true && state.isInternetReachable !== false;
      setOnline(online);
    });
    void sync();
    // At 5 AM every phone uploads, so one round can miss a phone that uploads a
    // minute later. This check runs on every tick and reads any backup that is
    // still new, so all phones end with the same sales and the same reports.
    const catchUp = async () => {
      const state = useSync.getState();
      if (!state.online || state.syncing) return;
      if (!(await hasNewerCloudBackup())) return;
      await pullSharedData();
      await queryClient.invalidateQueries();
      await state.refresh();
    };
    // Auto sync at 5 AM. It uses the same lock as the manual button, so the two never overlap.
    const autoSync = () => {
      const state = useSync.getState();
      if (!state.online) {
        void state.refresh();
        return;
      }
      const now = new Date();
      const fiveAm = new Date(now);
      fiveAm.setHours(AUTO_SYNC_HOUR, 0, 0, 0);
      if (now < fiveAm) {
        void state.refresh();
        return;
      }
      if (state.pending > 0) {
        // Already synced after 5 AM today? Then wait for tomorrow.
        if (state.lastSyncAt && new Date(state.lastSyncAt) >= fiveAm) return;
        void state.sync();
        return;
      }
      // Nothing to send. Still bring the other phone's menu and settings down
      // once a day, so both phones show the same menu and the same UPI IDs.
      void sharedPullDue()
        .then(async (due) => {
          if (!due) {
            await state.refresh();
            return;
          }
          try {
            await pullSharedData();
            await queryClient.invalidateQueries();
          } catch (error) {
            // Mark the try, so a phone that cannot reach the cloud waits until
            // tomorrow instead of trying every five minutes.
            await setSetting('last_shared_pull_at', new Date().toISOString());
            console.warn('Shared data pull skipped:', error instanceof Error ? error.message : error);
          }
          await state.refresh();
        })
        .catch(() => {});
    };
    const maybeAutoSync = () => {
      void catchUp()
        .catch(() => undefined)
        .then(() => autoSync());
    };
    const timer = setInterval(maybeAutoSync, AUTO_SYNC_CHECK_MS);
    return () => {
      clearInterval(timer);
      unsubscribe();
    };
  }, [queryClient, refresh, setOnline, sync]);
  return null;
}

/**
 * Asks the update link for a new release every two minutes. When a newer build
 * exists, a small bar shows at the top. Nothing downloads until the user taps
 * the bar. Home uses the same check, so both stay in step.
 */
function UpdateBanner() {
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const updateCheck = useUpdateCheck();
  const version = updateCheck.data?.hasUpdate ? updateCheck.data.latest.version : null;

  if (!version) return null;
  return (
    <Pressable
      onPress={() => router.push('/updates')}
      accessibilityRole="button"
      style={{
        backgroundColor: colors.darkBg,
        // Keep the text below the status bar.
        paddingTop: insets.top + 10,
        paddingBottom: 10,
        paddingHorizontal: spacing.lg,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
      }}
    >
      <Ionicons name="cloud-download-outline" size={16} color={colors.brand} />
      <Text style={{ fontFamily: font.semibold, fontSize: 12, color: '#F7F4EC' }}>
        Version {version} is ready. Tap to update.
      </Text>
    </Pressable>
  );
}

export default function AppLayout() {
  const user = useAuth((state) => state.user);
  const { width } = useWindowDimensions();
  if (!user) return <Redirect href="/login" />;

  return (
    <View style={{ flex: 1 }}>
      <UpdateBanner />
      {width >= 820 ? <TabletLayout /> : <PhoneLayout />}
    </View>
  );
}

function PhoneLayout() {
  const { colors } = useTheme();
  return (
    <>
      <SyncBridge />
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: colors.text,
          tabBarInactiveTintColor: colors.textSecondary,
          tabBarStyle: {
            backgroundColor: colors.bg,
            borderTopWidth: 0,
            height: 78,
            paddingTop: 10,
            paddingBottom: 12,
            paddingHorizontal: 8,
            shadowColor: 'transparent',
            elevation: 0,
          },
          tabBarBackground: () => (
            <View
              style={{
                position: 'absolute',
                left: 12,
                right: 12,
                top: 6,
                bottom: 8,
                backgroundColor: colors.card,
                borderRadius: 22,
                borderWidth: 1,
                borderColor: colors.border,
              }}
            />
          ),
          tabBarHideOnKeyboard: true,
          tabBarLabelStyle: { fontFamily: font.medium, fontSize: 10, letterSpacing: 0.2 },
          sceneStyle: { backgroundColor: colors.bg },
          // Plain button: no ripple, no press shadow, no opacity change.
          tabBarButton: (props) => (
            <Pressable
              onPress={props.onPress ?? undefined}
              accessibilityRole="button"
              accessibilityLabel={props.accessibilityLabel ?? undefined}
              accessibilityState={props.accessibilityState}
              testID={props.testID}
              android_ripple={{ color: 'transparent' }}
              style={[props.style as never, { backgroundColor: 'transparent' }]}
            >
              {typeof props.children === 'function'
                ? (props.children as (p: unknown) => ReactNode)(props)
                : (props.children as ReactNode)}
            </Pressable>
          ),
        }}
      >
        {TABS.map((tab) => (
          <Tabs.Screen
            key={tab.name}
            name={tab.name}
            options={{
              title: tab.title,
              tabBarIcon: ({ color, focused }) =>
                tab.name === 'billing' ? (
                  <View
                    style={{
                      width: 48,
                      height: 32,
                      borderRadius: radius.pill,
                      backgroundColor: colors.brand,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Ionicons name="add" size={22} color="#202321" />
                  </View>
                ) : (
                  <Pop active={focused}>
                    <Ionicons name={focused ? tab.activeIcon : tab.icon} size={22} color={String(color)} />
                  </Pop>
                ),
            }}
          />
        ))}
        {HIDDEN_ROUTES.map((route) => (
          <Tabs.Screen key={route} name={route} options={{ href: null }} />
        ))}
      </Tabs>
    </>
  );
}

function TabletLayout() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const pathname = usePathname();

  const items: { path: string; title: string; icon: IconName }[] = [
    { path: '/home', title: 'Home', icon: 'home-outline' },
    { path: '/billing', title: 'Billing', icon: 'add-circle-outline' },
    { path: '/orders', title: 'Live', icon: 'receipt-outline' },
    { path: '/kitchen', title: 'Kitchen', icon: 'flame-outline' },
    { path: '/history', title: 'History', icon: 'time-outline' },
    { path: '/inventory', title: 'Stock', icon: 'cube-outline' },
    { path: '/more', title: 'More', icon: 'menu-outline' },
  ];

  return (
    <View style={{ flex: 1, flexDirection: 'row', backgroundColor: colors.bg }}>
      <SyncBridge />
      <View
        style={{
          width: 92,
          backgroundColor: colors.card,
          borderRightWidth: 1,
          borderRightColor: colors.border,
          paddingTop: insets.top + spacing.lg,
          alignItems: 'center',
          gap: spacing.xs,
        }}
      >
        <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.md }}>
          <Ionicons name="fast-food" size={20} color="#202321" />
        </View>
        {items.map((item) => {
          const active = pathname === item.path || pathname.startsWith(`${item.path}/`);
          return (
            <Pressable
              key={item.path}
              onPress={() => router.push(item.path as never)}
              accessibilityRole="button"
              accessibilityLabel={item.title}
              style={{
                width: 74,
                paddingVertical: 9,
                borderRadius: radius.md,
                alignItems: 'center',
                gap: 3,
                backgroundColor: active ? colors.bgSecondary : 'transparent',
              }}
            >
              <Ionicons name={item.icon} size={21} color={active ? colors.text : colors.textSecondary} />
              <Text style={{ fontFamily: font.medium, fontSize: 10, color: active ? colors.text : colors.textSecondary }}>{item.title}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={{ flex: 1 }}>
        <Slot />
      </View>
    </View>
  );
}
