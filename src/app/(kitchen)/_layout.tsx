import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { Redirect, Tabs } from 'expo-router';
import { Pressable, View } from 'react-native';
import { LiveSync } from '@/components/LiveSync';
import { UpdateBanner } from '@/components/UpdateBanner';
import { kitchenBoard } from '@/data/kitchenFlow';
import { homeForRole } from '@/lib/roles';
import { useAuth } from '@/state/auth';
import { useTheme } from '@/theme/ThemeContext';
import { font } from '@/theme/tokens';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const TABS: { name: string; title: string; icon: IconName; activeIcon: IconName }[] = [
  { name: 'board', title: 'Orders', icon: 'flame-outline', activeIcon: 'flame' },
  { name: 'history', title: 'History', icon: 'time-outline', activeIcon: 'time' },
  { name: 'account', title: 'Me', icon: 'person-outline', activeIcon: 'person' },
];

export default function KitchenLayout() {
  const { colors } = useTheme();
  const user = useAuth((state) => state.user);
  const board = useQuery({ queryKey: ['kitchenBoard'], queryFn: kitchenBoard, refetchInterval: 1500 });

  if (!user) return <Redirect href="/login" />;
  if (user.role !== 'kitchen') return <Redirect href={homeForRole(user.role) as never} />;

  const open = board.data?.length ?? 0;

  return (
    <View style={{ flex: 1 }}>
      <UpdateBanner href="/(kitchen)/updates" />
      <LiveSync />
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: colors.text,
          tabBarInactiveTintColor: colors.textSecondary,
          // A low bar keeps the order list on screen.
          tabBarStyle: {
            backgroundColor: colors.card,
            borderTopWidth: 1,
            borderTopColor: colors.border,
            height: 58,
            paddingTop: 5,
            paddingBottom: 6,
            elevation: 0,
          },
          tabBarLabelStyle: { fontFamily: font.medium, fontSize: 10 },
          tabBarIconStyle: { marginTop: 0 },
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
              tabBarBadge: tab.name === 'board' && open > 0 ? open : undefined,
              tabBarBadgeStyle: { backgroundColor: colors.brand, color: '#202321', fontFamily: font.bold, fontSize: 10 },
              tabBarIcon: ({ color, focused }) => (
                <Ionicons name={focused ? tab.activeIcon : tab.icon} size={20} color={String(color)} />
              ),
            }}
          />
        ))}
        <Tabs.Screen name="updates" options={{ href: null }} />
        <Tabs.Screen name="printer" options={{ href: null }} />
      </Tabs>
    </View>
  );
}
