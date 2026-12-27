import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { Redirect, Tabs } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LiveSync } from '@/components/LiveSync';
import { readyTokens } from '@/data/kitchenFlow';
import { homeForRole } from '@/lib/roles';
import { useAuth } from '@/state/auth';
import { useTheme } from '@/theme/ThemeContext';
import { font } from '@/theme/tokens';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

const TABS: { name: string; title: string; icon: IconName; activeIcon: IconName }[] = [
  { name: 'tokens', title: 'Live', icon: 'receipt-outline', activeIcon: 'receipt' },
  { name: 'new', title: 'New order', icon: 'add-circle-outline', activeIcon: 'add-circle' },
  { name: 'serve', title: 'Serve', icon: 'checkmark-done-outline', activeIcon: 'checkmark-done' },
  { name: 'account', title: 'More', icon: 'person-outline', activeIcon: 'person' },
];

export default function WaiterLayout() {
  const { colors } = useTheme();
  const user = useAuth((state) => state.user);
  const ready = useQuery({ queryKey: ['readyTokens'], queryFn: readyTokens, refetchInterval: 4000 });
  const insets = useSafeAreaInsets();
  const [banner, setBanner] = useState<string | null>(null);
  const seen = useRef<string[] | null>(null);

  // The kitchen just finished a token. Tell the waiter at once, even when the
  // Live screen is not open, with a short vibration and a message.
  useEffect(() => {
    if (!ready.data) return;
    const before = seen.current;
    seen.current = ready.data.map((token) => token.id);
    if (!before) return;
    const fresh = ready.data.filter((token) => !before.includes(token.id));
    if (!fresh.length) return;
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    setBanner(`Token ${fresh.map((token) => token.tokenNo).join(', ')} is ready to serve`);
    const timer = setTimeout(() => setBanner(null), 7000);
    return () => clearTimeout(timer);
  }, [ready.data]);

  if (!user) return <Redirect href="/login" />;
  if (user.role !== 'waiter') return <Redirect href={homeForRole(user.role) as never} />;

  const readyCount = ready.data?.length ?? 0;

  return (
    <View style={{ flex: 1 }}>
      <LiveSync />
      {banner ? (
        <View
          style={{
            position: 'absolute',
            left: 12,
            right: 12,
            top: insets.top + 6,
            zIndex: 50,
            backgroundColor: colors.darkBg,
            borderRadius: 14,
            paddingVertical: 10,
            paddingHorizontal: 14,
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            elevation: 8,
          }}
        >
          <Ionicons name="notifications" size={18} color={colors.brand} />
          <Text style={{ fontFamily: font.semibold, fontSize: 13, color: '#F7F4EC', flex: 1 }}>{banner}</Text>
        </View>
      ) : null}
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
            paddingHorizontal: 8,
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
              tabBarBadge: tab.name === 'serve' && readyCount > 0 ? readyCount : undefined,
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
