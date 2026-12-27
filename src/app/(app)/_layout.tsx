import { Ionicons } from '@expo/vector-icons';
import { Redirect, Slot, Tabs, usePathname, useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LiveSync } from '@/components/LiveSync';
import { Pop } from '@/components/motion';
import { useUpdateCheck } from '@/data/useUpdateCheck';
import { homeForRole, isStaffOnly } from '@/lib/roles';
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

/** The owner gets a business-only set of tabs: no billing and no kitchen. */
const OWNER_TABS = ['home', 'orders', 'more'];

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

const ALL_ROUTES = [...TABS.map((tab) => tab.name), ...HIDDEN_ROUTES];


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
  // The waiter and kitchen phones have their own dashboards.
  if (isStaffOnly(user.role)) return <Redirect href={homeForRole(user.role) as never} />;

  return (
    <View style={{ flex: 1 }}>
      <UpdateBanner />
      {width >= 820 ? <TabletLayout /> : <PhoneLayout />}
    </View>
  );
}

function PhoneLayout() {
  const { colors } = useTheme();
  const role = useAuth((state) => state.user?.role);
  const isOwner = role === 'admin';
  const tabs = isOwner ? TABS.filter((tab) => OWNER_TABS.includes(tab.name)) : TABS;
  const hidden = ALL_ROUTES.filter((name) => !tabs.some((tab) => tab.name === name));
  return (
    <>
      <LiveSync />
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
        {tabs.map((tab) => (
          <Tabs.Screen
            key={tab.name}
            name={tab.name}
            options={{
              title: tab.name === 'orders' ? 'Ended' : tab.title,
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
        {hidden.map((route) => (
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

  const role = useAuth((state) => state.user?.role);
  const isOwner = role === 'admin';
  const items: { path: string; title: string; icon: IconName }[] = isOwner
    ? [
        { path: '/home', title: 'Home', icon: 'home-outline' },
        { path: '/orders', title: 'Ended', icon: 'receipt-outline' },
        { path: '/dashboard', title: 'Business', icon: 'grid-outline' },
        { path: '/reports', title: 'Reports', icon: 'bar-chart-outline' },
        { path: '/menu', title: 'Menu', icon: 'fast-food-outline' },
        { path: '/staff', title: 'Staff', icon: 'key-outline' },
        { path: '/more', title: 'More', icon: 'menu-outline' },
      ]
    : [
        { path: '/home', title: 'Home', icon: 'home-outline' },
        { path: '/billing', title: 'Billing', icon: 'add-circle-outline' },
        { path: '/orders', title: 'Ended', icon: 'receipt-outline' },
        { path: '/kitchen', title: 'Kitchen', icon: 'flame-outline' },
        { path: '/history', title: 'History', icon: 'time-outline' },
        { path: '/inventory', title: 'Stock', icon: 'cube-outline' },
        { path: '/more', title: 'More', icon: 'menu-outline' },
      ];

  return (
    <View style={{ flex: 1, flexDirection: 'row', backgroundColor: colors.bg }}>
      <LiveSync />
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
