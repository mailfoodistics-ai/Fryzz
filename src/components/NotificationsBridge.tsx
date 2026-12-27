import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { AppState, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { liveTokens, type LiveToken } from '@/data/kitchenFlow';
import { formatPaise } from '@/lib/money';
import { formatToken } from '@/lib/token';
import { notifyNow, prepareNotifications } from '@/lib/notifications';
import type { StaffRole } from '@/lib/roles';
import { useAuth } from '@/state/auth';
import { useTheme } from '@/theme/ThemeContext';
import { font, spacing } from '@/theme/tokens';

type Message = { title: string; body: string };

function newOrderMessage(token: LiveToken, role: StaffRole): Message {
  if (role === 'kitchen') {
    return {
      title: `New order · token ${formatToken(token.tokenNo)}`,
      body: `${token.itemCount} ${token.itemCount === 1 ? 'item' : 'items'} to make.`,
    };
  }
  return {
    title: `New order · token ${formatToken(token.tokenNo)}`,
    body: `${token.itemCount} ${token.itemCount === 1 ? 'item' : 'items'} · ${formatPaise(token.totalPaise)}`,
  };
}

/**
 * Watches the live orders of this phone and tells the right person.
 *
 * - Kitchen: a new order, or more items on an open token.
 * - Waiter: a token the kitchen finished.
 * - Owner and manager: a new order, a ready token, and a finished token.
 *
 * The app is open: a banner at the top and a short vibration. The app is in the
 * background: a system notification, so the phone still calls attention.
 */
export function NotificationsBridge() {
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const user = useAuth((state) => state.user);
  const role = user?.role ?? null;
  const [banner, setBanner] = useState<Message | null>(null);
  const previous = useRef<Map<string, LiveToken> | null>(null);
  const previousReady = useRef<Set<string> | null>(null);

  useEffect(() => {
    if (!user) return;
    void prepareNotifications();
  }, [user]);

  const tokens = useQuery({
    queryKey: ['liveTokens'],
    queryFn: liveTokens,
    // The owner does not serve tokens, so a slower read keeps the phone light.
    refetchInterval: role === 'admin' ? 15000 : role === 'manager' ? 8000 : 4000,
    enabled: !!user,
  });

  useEffect(() => {
    if (!user || !role || !tokens.data) return;
    const before = previous.current;
    const beforeReady = previousReady.current;
    previous.current = new Map(tokens.data.map((token) => [token.id, token]));
    previousReady.current = new Set(tokens.data.filter((token) => token.status === 'ready').map((token) => token.id));
    // The first read only fills the memory. Nothing is old news on this phone.
    if (!before || !beforeReady) return;

    const messages: Message[] = [];
    if (role === 'kitchen') {
      for (const token of tokens.data) {
        const old = before.get(token.id);
        if (!old) {
          messages.push(newOrderMessage(token, role));
        } else if (token.itemCount > old.itemCount) {
          messages.push({
            title: `Token ${formatToken(token.tokenNo)} has more items`,
            body: `${token.itemCount} ${token.itemCount === 1 ? 'item' : 'items'} now.`,
          });
        }
      }
    } else if (role === 'waiter') {
      for (const token of tokens.data) {
        if (token.status === 'ready' && !beforeReady.has(token.id)) {
          messages.push({
            title: `Token ${formatToken(token.tokenNo)} is ready`,
            body: `The kitchen finished it. Go and serve.`,
          });
        }
      }
    } else {
      for (const token of tokens.data) {
        if (!before.has(token.id)) {
          messages.push(newOrderMessage(token, role));
        } else if (token.status === 'ready' && !beforeReady.has(token.id)) {
          messages.push({
            title: `Token ${formatToken(token.tokenNo)} is ready`,
            body: 'The kitchen finished this token.',
          });
        }
      }
      for (const [id, old] of before) {
        if (!tokens.data.some((token) => token.id === id)) {
          messages.push({
            title: `Token ${formatToken(old.tokenNo)} finished`,
            body: `${formatPaise(old.totalPaise)} · ${old.paymentStatus === 'paid' ? 'Paid' : 'Payment due'}`,
          });
        }
      }
    }

    if (!messages.length) return;
    const first = messages.slice(0, 3);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    if (AppState.currentState === 'active') {
      setBanner(first[0]);
      const timer = setTimeout(() => setBanner(null), 7000);
      return () => clearTimeout(timer);
    }
    for (const message of first) void notifyNow(message.title, message.body);
  }, [tokens.data, role, user]);

  if (!banner) return null;

  return (
    <Pressable
      onPress={() => {
        setBanner(null);
        router.push((role === 'kitchen' ? '/board' : role === 'waiter' ? '/serve' : '/orders') as never);
      }}
      accessibilityRole="button"
      style={{
        position: 'absolute',
        left: 12,
        right: 12,
        top: insets.top + 6,
        zIndex: 100,
        backgroundColor: colors.darkBg,
        borderRadius: 14,
        paddingVertical: 10,
        paddingHorizontal: 14,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        elevation: 10,
        shadowColor: '#000000',
        shadowOpacity: 0.18,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 3 },
      }}
    >
      <Ionicons name="notifications" size={20} color={colors.brand} />
      <View style={{ flex: 1 }}>
        <Text style={{ fontFamily: font.semibold, fontSize: 13, color: '#F7F4EC' }} numberOfLines={1}>
          {banner.title}
        </Text>
        <Text style={{ fontFamily: font.regular, fontSize: 11, color: '#B9BDB4' }} numberOfLines={1}>
          {banner.body}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color="#B9BDB4" />
    </Pressable>
  );
}
