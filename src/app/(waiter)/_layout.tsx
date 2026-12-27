import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { Redirect, Tabs } from 'expo-router';
import { Pressable, View } from 'react-native';
import { LiveSync } from '@/components/LiveSync';
import { billTokens, serveTokens } from '@/data/kitchenFlow';
import { homeForRole } from '@/lib/roles';
import { useAuth } from '@/state/auth';
import { useTheme } from '@/theme/ThemeContext';
import { font } from '@/theme/tokens';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const TABS: { name: string; title: string; icon: IconName; activeIcon: IconName }[] = [
  { name: 'new', title: 'Billing', icon: 'add-circle-outline', activeIcon: 'add-circle' },
  { name: 'tokens', title: 'Live', icon: 'receipt-outline', activeIcon: 'receipt' },
  { name: 'serve', title: 'Serve', icon: 'checkmark-done-outline', activeIcon: 'checkmark-done' },
  { name: 'bill', title: 'Bill', icon: 'cash-outline', activeIcon: 'cash' },
  { name: 'account', title: 'More', icon: 'person-outline', activeIcon: 'person' },
];

export default function WaiterLayout() {
  const { colors } = useTheme();
  const user = useAuth((state) => state.user);
  const serve = useQuery({ queryKey: ['serveTokens'], queryFn: serveTokens, refetchInterval: 4000 });
  const bill = useQuery({ queryKey: ['billTokens'], queryFn: billTokens, refetchInterval: 4000 });

  if (!user) return <Redirect href="/login" />;
  if (user.role !== 'waiter') return <Redirect href={homeForRole(user.role) as never} />;

  const serveCount = serve.data?.length ?? 0;
  const billCount = bill.data?.length ?? 0;
  const badges: Record<string, number> = { serve: serveCount, bill: billCount };

  return (
    <View style={{ flex: 1 }}>
      <LiveSync />
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: colors.text,
          tabBarInactiveTintColor: colors.textSecondary,
          tabBarStyle: {
            backgroundColor: colors.bg,
            borderTopWidth: 0,
            height: 74,
            paddingTop: 8,
            paddingBottom: 10,
            paddingHorizontal: 6,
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
          tabBarLabelStyle: { fontFamily: font.medium, fontSize: 10 },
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
              tabBarBadge: badges[tab.name] ? badges[tab.name] : undefined,
              tabBarBadgeStyle: { backgroundColor: colors.brand, color: '#202321', fontFamily: font.bold, fontSize: 10 },
              tabBarIcon: ({ color, focused }) => (
                <Ionicons name={focused ? tab.activeIcon : tab.icon} size={22} color={String(color)} />
              ),
            }}
          />
        ))}
      </Tabs>
    </View>
  );
}
