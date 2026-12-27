import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { ReceiptSheet } from '@/components/ReceiptSheet';
import { Badge, Card, EmptyState, Header, Screen, SectionTitle, Txt } from '@/components/ui';
import { historyOrders } from '@/data/orders';
import { prettyDate, prettyTime } from '@/lib/dates';
import { formatPaise } from '@/lib/money';
import { formatToken } from '@/lib/token';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

/**
 * Ended orders for the owner and the manager.
 * Live work belongs to the waiter and the kitchen phones, so this list shows
 * only the finished and cancelled bills. It keeps the owner screen about the
 * business and keeps the cloud copy small.
 */
export default function EndedOrdersScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [billFor, setBillFor] = useState<string | null>(null);

  const ended = useQuery({
    queryKey: ['endedOrders', search],
    queryFn: () => historyOrders({ search: search.trim() || undefined, limit: 100 }),
  });

  const rows = ended.data ?? [];

  return (
    <Screen padded scroll>
      <Header title="Ended orders" subtitle={rows.length ? `${rows.length} recent bills` : 'No finished bills yet'} />

      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.sm,
          backgroundColor: colors.card,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: colors.border,
          paddingHorizontal: spacing.md,
          height: 46,
          marginBottom: spacing.md,
        }}
      >
        <Ionicons name="search" size={17} color={colors.textSecondary} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Token, item or invoice"
          placeholderTextColor={colors.textSecondary}
          returnKeyType="search"
          accessibilityLabel="Search ended orders"
          style={{ flex: 1, fontFamily: font.medium, fontSize: 14, color: colors.text, paddingVertical: 0 }}
        />
        {search ? (
          <Pressable onPress={() => setSearch('')} accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={8}>
            <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
          </Pressable>
        ) : null}
      </View>

      {!ended.isLoading && rows.length === 0 ? (
        <EmptyState
          icon="checkmark-done-outline"
          title="Nothing ended yet"
          message={search ? 'No bill matches this search.' : 'Served and cancelled bills show here.'}
        />
      ) : null}

      <View style={{ gap: spacing.sm }}>
        {rows.map((order) => {
          const paid = order.payment_status === 'paid';
          return (
            <Card key={order.id} padded={false}>
              <Pressable
                onPress={() => router.push(`/(app)/order/${order.id}`)}
                accessibilityRole="button"
                accessibilityLabel={`Open bill ${order.invoice_no ?? order.token_no}`}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, opacity: pressed ? 0.75 : 1 })}
              >
                <View style={{ width: 54, height: 54, borderRadius: radius.md, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontFamily: font.bold, fontSize: 18, color: colors.text }}>{formatToken(order.token_no)}</Text>
                  <Text style={{ fontFamily: font.regular, fontSize: 9, color: colors.textSecondary }}>TOKEN</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Txt variant="bodyStrong" numberOfLines={1}>
                    {order.invoice_no ?? `Token ${formatToken(order.token_no)}`}
                  </Txt>
                  <Txt variant="small" tone="muted" numberOfLines={1}>
                    {prettyDate(order.business_date)} · {prettyTime(order.created_at)}
                    {order.customer_name ? ` · ${order.customer_name}` : ''}
                  </Txt>
                  <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }}>
                    <Badge label={paid ? 'Paid' : order.payment_status === 'refunded' ? 'Refunded' : 'Unpaid'} tone={paid ? 'success' : 'warning'} size="sm" />
                    {order.status === 'cancelled' ? <Badge label="Cancelled" tone="error" size="sm" /> : null}
                  </View>
                </View>
                <View style={{ alignItems: 'flex-end', gap: 6 }}>
                  <Text style={{ fontFamily: font.bold, fontSize: 15, color: colors.text }}>{formatPaise(order.total_paise)}</Text>
                  <Pressable
                    onPress={() => setBillFor(order.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`Print bill for token ${order.token_no}`}
                    hitSlop={8}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
                  >
                    <Ionicons name="print-outline" size={14} color={colors.textSecondary} />
                    <Text style={{ fontFamily: font.medium, fontSize: 11, color: colors.textSecondary }}>Bill</Text>
                  </Pressable>
                </View>
              </Pressable>
            </Card>
          );
        })}
      </View>

      {rows.length ? (
        <>
          <SectionTitle title="Only ended bills" />
          <Txt variant="small" tone="muted">
            Open tokens stay on the waiter and kitchen phones. This phone keeps the finished history and the reports.
          </Txt>
        </>
      ) : null}

      {billFor ? (
        <ReceiptSheet orderId={billFor} template="bill" visible={!!billFor} onClose={() => setBillFor(null)} />
      ) : null}
    </Screen>
  );
}
