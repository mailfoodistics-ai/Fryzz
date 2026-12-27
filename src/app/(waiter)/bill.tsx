import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ReceiptSheet } from '@/components/ReceiptSheet';
import { Badge, Button, Card, EmptyState, Header, Screen, SectionTitle, Txt } from '@/components/ui';
import { billTokens } from '@/data/kitchenFlow';
import { historyOrders } from '@/data/orders';
import { prettyTime } from '@/lib/dates';
import { formatPaise } from '@/lib/money';
import { formatToken } from '@/lib/token';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

/**
 * The bill list: served tokens that still need the money. The bill page shows
 * the full bill, takes cash or UPI, prints it and moves the token to History.
 */
export default function WaiterBillScreen() {
  const { colors } = useTheme();
  const router = useRouter();

  const toBill = useQuery({ queryKey: ['billTokens'], queryFn: billTokens, refetchInterval: 1500 });
  const recent = useQuery({ queryKey: ['waiterRecentBills'], queryFn: () => historyOrders({ limit: 15 }), refetchInterval: 15000 });
  const [billFor, setBillFor] = useState<string | null>(null);

  const tokens = toBill.data ?? [];

  return (
    <Screen padded scroll>
      <Header
        title="Bill"
        subtitle={tokens.length ? `${tokens.length} to bill` : 'Nothing to bill'}
        onBack={() => router.back()}
      />

      {!toBill.isLoading && tokens.length === 0 ? (
        <EmptyState icon="cash-outline" title="No bill waiting" message="A served token comes here for the money." />
      ) : null}

      <View style={{ gap: spacing.sm }}>
        {tokens.map((token) => {
          const left = Math.max(0, token.totalPaise - token.paidPaise);
          return (
            <Pressable
              key={token.id}
              onPress={() => router.push(`/(waiter)/token?id=${token.id}&bill=1` as never)}
              accessibilityRole="button"
              accessibilityLabel={`Bill token ${token.tokenNo}`}
            >
              <Card style={{ gap: spacing.sm }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                  <View style={{ width: 46, height: 46, borderRadius: radius.md, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ fontFamily: font.bold, fontSize: 17, color: colors.text }}>{formatToken(token.tokenNo)}</Text>
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ fontFamily: font.semibold, fontSize: 15, color: colors.text }} numberOfLines={1}>
                      Token {formatToken(token.tokenNo)}
                    </Text>
                    <Text style={{ fontFamily: font.medium, fontSize: 11, color: colors.textSecondary }} numberOfLines={1}>
                      {token.totalQty} items · {prettyTime(token.createdAt)}
                    </Text>
                  </View>
                  <Badge label={left > 0 ? formatPaise(left) : 'Paid'} tone={left > 0 ? 'warning' : 'success'} size="sm" />
                </View>
                <Button
                  title={left > 0 ? `Take ${formatPaise(left)} and bill` : 'Close and print bill'}
                  icon="cash-outline"
                  size="sm"
                  onPress={() => router.push(`/(waiter)/token?id=${token.id}&bill=1` as never)}
                />
              </Card>
            </Pressable>
          );
        })}
      </View>

      <SectionTitle title="Recent bills" action={<Txt variant="small" tone="muted">Last 15</Txt>} />
      <Card padded={false}>
        {(recent.data ?? []).length === 0 ? (
          <View style={{ padding: spacing.lg }}>
            <Txt variant="small" tone="muted">No closed bills yet.</Txt>
          </View>
        ) : null}
        {(recent.data ?? []).map((order, index) => (
          <Pressable
            key={order.id}
            onPress={() => setBillFor(order.id)}
            accessibilityRole="button"
            accessibilityLabel={`Print bill for token ${order.token_no}`}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.sm,
              paddingHorizontal: spacing.lg,
              paddingVertical: spacing.sm,
              borderTopWidth: index === 0 ? 0 : 1,
              borderTopColor: colors.border,
            }}
          >
            <Text style={{ fontFamily: font.semibold, fontSize: 14, color: colors.text, width: 42 }}>{formatToken(order.token_no)}</Text>
            <Txt variant="small" tone="muted" style={{ flex: 1 }} numberOfLines={1}>
              {prettyTime(order.created_at)} · {formatPaise(order.total_paise)} · {order.payment_status === 'paid' ? 'Paid' : 'Unpaid'}
            </Txt>
            <Ionicons name="print-outline" size={16} color={colors.textSecondary} />
          </Pressable>
        ))}
      </Card>

      {billFor ? (
        <ReceiptSheet orderId={billFor} template="bill" visible={!!billFor} autoPrint={false} onClose={() => setBillFor(null)} />
      ) : null}
    </Screen>
  );
}
