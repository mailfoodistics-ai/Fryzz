import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { Redirect, Tabs } from 'expo-router';
import { Pressable, View } from 'react-native';
import { LiveSync } from '@/components/LiveSync';
import { UpdateBanner } from '@/components/UpdateBanner';
import { billTokens, liveTokens } from '@/data/kitchenFlow';
import { homeForRole } from '@/lib/roles';
import { useAuth } from '@/state/auth';
import { useTheme } from '@/theme/ThemeContext';
import { font } from '@/theme/tokens';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const TABS: { name: string; title: string; icon: IconName; activeIcon: IconName }[] = [
  { name: 'tokens', title: 'Live', icon: 'receipt-outline', activeIcon: 'receipt' },
  { name: 'account', title: 'Me', icon: 'person-outline', activeIcon: 'person' },
];

/** The other waiter pages sit behind the quick action buttons, not the bar. */
const HIDDEN = ['new', 'serve', 'bill', 'history', 'token', 'updates', 'printer'];

export default function WaiterLayout() {
  const { colors } = useTheme();
  const user = useAuth((state) => state.user);
  const live = useQuery({ queryKey: ['liveTokens'], queryFn: liveTokens, refetchInterval: 1500 });

  if (!user) return <Redirect href="/login" />;
  if (user.role !== 'waiter') return <Redirect href={homeForRole(user.role) as never} />;

  // The badge counts the tokens still in the live list.
  const open = (live.data ?? []).filter((token) => !token.allServed).length;

  return (
    <View style={{ flex: 1 }}>
      <UpdateBanner href="/(waiter)/updates" />
      <LiveSync />
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: colors.text,
          tabBarInactiveTintColor: colors.textSecondary,
          tabBarStyle: {
            backgroundColor: colors.card,
            borderTopWidth: 1,
            borderTopColor: colors.border,
            height: 62,
            paddingTop: 6,
            paddingBottom: 8,
            elevation: 0,
          },
          tabBarLabelStyle: { fontFamily: font.medium, fontSize: 11 },
          sceneStyle: { backgroundColor: colors.bg },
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
                ? (props.children as (p: unknown) => unknown)(props) as never
                : (props.children as never)}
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
              tabBarBadge: tab.name === 'tokens' && open > 0 ? open : undefined,
              tabBarBadgeStyle: { backgroundColor: colors.brand, color: '#202321', fontFamily: font.bold, fontSize: 10 },
              tabBarIcon: ({ color, focused }) => (
                <Ionicons name={focused ? tab.activeIcon : tab.icon} size={22} color={String(color)} />
              ),
            }}
          />
        ))}
        {HIDDEN.map((name) => (
          <Tabs.Screen key={name} name={name} options={{ href: null }} />
        ))}
      </Tabs>
    </View>
  );
}
