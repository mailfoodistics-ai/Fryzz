import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ReceiptSheet } from '@/components/ReceiptSheet';
import { Badge, Card, EmptyState, Header, Screen, Txt } from '@/components/ui';
import { historyOrders } from '@/data/orders';
import { prettyTime } from '@/lib/dates';
import { formatPaise } from '@/lib/money';
import { formatToken } from '@/lib/token';
import { useTheme } from '@/theme/ThemeContext';
import { font, spacing } from '@/theme/tokens';

/** Closed bills of this shop, for the waiter and the kitchen phones. */
export function StaffHistory({ title, hint }: { title: string; hint: string }) {
  const { colors } = useTheme();
  const router = useRouter();
  const [billFor, setBillFor] = useState<string | null>(null);

  const orders = useQuery({
    queryKey: ['staffHistory'],
    queryFn: () => historyOrders({ limit: 120 }),
    refetchInterval: 15000,
  });

  const list = orders.data ?? [];
  const revenue = list
    .filter((order) => order.status === 'completed')
    .reduce((sum, order) => sum + order.total_paise - order.refunded_paise, 0);

  return (
    <Screen padded scroll>
      <Header
        title={title}
        subtitle={list.length ? `${list.length} bills · ${formatPaise(revenue)}` : hint}
        onBack={() => router.back()}
      />

      {!orders.isLoading && list.length === 0 ? (
        <EmptyState icon="time-outline" title="No bills yet" message="A closed bill appears here." />
      ) : null}

      <View style={{ gap: spacing.sm }}>
        {list.map((order) => (
          <Pressable
            key={order.id}
            onPress={() => setBillFor(order.id)}
            accessibilityRole="button"
            accessibilityLabel={`Print bill for token ${order.token_no}`}
          >
            <Card padded={false}>
              <View style={{ flexDirection: 'row', alignItems: 'center', padding: spacing.sm, paddingHorizontal: spacing.md, gap: spacing.md }}>
                <View style={{ width: 44, height: 44, borderRadius: 10, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontFamily: font.bold, fontSize: 16, color: colors.text }}>{formatToken(order.token_no)}</Text>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Badge label={order.status === 'completed' ? 'Billed' : 'Cancelled'} tone={order.status === 'completed' ? 'success' : 'error'} size="sm" />
                    <Badge label={order.payment_status === 'paid' ? 'Paid' : 'Due'} tone={order.payment_status === 'paid' ? 'success' : 'warning'} size="sm" />
                  </View>
                  <Txt variant="small" tone="muted" style={{ marginTop: 2 }} numberOfLines={1}>
                    {prettyTime(order.created_at)}
                    {order.invoice_no ? ` · ${order.invoice_no}` : ''}
                  </Txt>
                </View>
                <Txt variant="bodyStrong">{formatPaise(order.total_paise)}</Txt>
              </View>
            </Card>
          </Pressable>
        ))}
      </View>

      {billFor ? (
        <ReceiptSheet orderId={billFor} template="bill" visible={!!billFor} autoPrint={false} onClose={() => setBillFor(null)} />
      ) : null}
    </Screen>
  );
}
