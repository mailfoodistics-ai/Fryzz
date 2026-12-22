import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { ReceiptSheet } from '@/components/ReceiptSheet';
import { Badge, Button, Card, Chip, EmptyState, Header, Screen, SectionTitle, Txt } from '@/components/ui';
import { historyOrders, orderItems } from '@/data/orders';
import { portionProgressByItem } from '@/data/kitchen';
import { addDays, istDate, prettyDateShort, prettyTime } from '@/lib/dates';
import { formatPaise } from '@/lib/money';
import { formatToken } from '@/lib/token';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

const RANGES = [
  { label: 'Today', days: 0 },
  { label: '7 days', days: 6 },
  { label: '30 days', days: 29 },
  { label: 'All', days: -1 },
];

export default function HistoryScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const today = istDate();
  const [search, setSearch] = useState('');
  const [rangeIndex, setRangeIndex] = useState(1);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ orderId: string; template: 'token' | 'bill' } | null>(null);

  const range = RANGES[rangeIndex];
  const from = range.days >= 0 ? addDays(today, -range.days) : undefined;
  const to = range.days >= 0 ? today : undefined;

  const orders = useQuery({
    queryKey: ['history', from, to, search],
    queryFn: () => historyOrders({ from, to, search: search || undefined, limit: 120 }),
  });
  const expandedItems = useQuery({
    queryKey: ['historyItems', expanded],
    queryFn: () => orderItems(expanded!),
    enabled: !!expanded,
  });
  const progress = useQuery({ queryKey: ['portionProgress'], queryFn: portionProgressByItem });

  const totals = useMemo(() => {
    const list = (orders.data ?? []).filter((order) => order.status === 'completed');
    return {
      count: list.length,
      revenue: list.reduce((sum, order) => sum + order.total_paise - order.refunded_paise, 0),
    };
  }, [orders.data]);

  return (
    <Screen padded scroll>
      <Header title="History" subtitle={`${totals.count} completed orders · ${formatPaise(totals.revenue)}`} onBack={() => router.back()} />

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, paddingHorizontal: spacing.md, height: 48, marginTop: spacing.lg }}>
        <Ionicons name="search" size={18} color={colors.textSecondary} />
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search token, item, invoice or name"
          placeholderTextColor={colors.textSecondary}
          style={{ flex: 1, color: colors.text, fontFamily: font.regular, fontSize: 15 }}
        />
        {search ? (
          <Pressable onPress={() => setSearch('')} accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={8}>
            <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
          </Pressable>
        ) : null}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm, paddingVertical: spacing.md }}>
        {RANGES.map((option, index) => (
          <Chip key={option.label} label={option.label} active={rangeIndex === index} onPress={() => setRangeIndex(index)} />
        ))}
      </ScrollView>

      {(orders.data ?? []).length === 0 && !orders.isLoading ? (
        <EmptyState icon="time-outline" title="No finished orders" message={search ? 'No order matches this search.' : 'Completed and cancelled orders appear here. They stay in History for your records.'} />
      ) : null}

      <View style={{ gap: spacing.sm }}>
        {(orders.data ?? []).map((order) => {
          const isOpen = expanded === order.id;
          const outstanding = Math.max(0, order.total_paise - order.paid_paise + order.refunded_paise);
          return (
            <Card key={order.id} padded={false}>
              <Pressable onPress={() => setExpanded(isOpen ? null : order.id)} accessibilityRole="button" accessibilityLabel={`Token ${order.token_no}`}>
                <View style={{ flexDirection: 'row', alignItems: 'center', padding: spacing.md, gap: spacing.md }}>
                  <View style={{ width: 52, height: 52, borderRadius: radius.md, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ fontFamily: font.medium, fontSize: 8, color: colors.textSecondary }}>TOKEN</Text>
                    <Text style={{ fontFamily: font.bold, fontSize: 18, color: colors.text }}>{formatToken(order.token_no)}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <Badge label={order.status} tone={order.status === 'completed' ? 'success' : 'error'} size="sm" />
                      <Badge label={order.payment_status.replace('_', ' ')} tone={order.payment_status === 'paid' ? 'success' : 'warning'} size="sm" />
                      {order.invoice_no ? <Txt variant="small" tone="muted">{order.invoice_no}</Txt> : null}
                    </View>
                    <Txt variant="small" tone="muted" style={{ marginTop: 4 }}>
                      {prettyDateShort(order.business_date)} · {prettyTime(order.created_at)}
                      {order.customer_name ? ` · ${order.customer_name}` : ''}
                    </Txt>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Txt variant="bodyStrong">{formatPaise(order.total_paise)}</Txt>
                    <Txt variant="small" tone={outstanding > 0 ? 'warning' : 'muted'}>{outstanding > 0 ? `${formatPaise(outstanding)} due` : 'Settled'}</Txt>
                  </View>
                </View>
              </Pressable>

              {isOpen ? (
                <View style={{ paddingHorizontal: spacing.md, paddingBottom: spacing.md }}>
                  <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm, gap: 4 }}>
                    {(expandedItems.data ?? []).map((item) => {
                      const handed = progress.data?.[item.id]?.handed ?? 0;
                      return (
                        <View key={item.id} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                          <Text style={{ fontFamily: font.medium, fontSize: 13, color: colors.text, flex: 1 }} numberOfLines={1}>
                            {item.qty} × {item.name}
                            {item.variant_name ? ` (${item.variant_name})` : ''}
                          </Text>
                          <View style={{ alignItems: 'flex-end' }}>
                            <Text style={{ fontFamily: font.semibold, fontSize: 12, color: colors.text, fontVariant: ['tabular-nums'] }}>{formatPaise(item.line_total_paise)}</Text>
                            <Text style={{ fontFamily: font.regular, fontSize: 10, color: handed >= item.qty ? colors.success : colors.textSecondary }}>
                              {handed >= item.qty ? 'Handed over' : `${handed}/${item.qty} handed`}
                            </Text>
                          </View>
                        </View>
                      );
                    })}
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.sm }}>
                      <Txt variant="small" tone="muted">Paid {formatPaise(order.paid_paise)}{order.refunded_paise > 0 ? ` · Refunded ${formatPaise(order.refunded_paise)}` : ''}</Txt>
                      <Txt variant="smallStrong">{formatPaise(order.total_paise)}</Txt>
                    </View>
                  </View>
                  <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md }}>
                    <Pressable
                      onPress={() => setReceipt({ orderId: order.id, template: 'bill' })}
                      accessibilityRole="button"
                      style={{ flex: 1, height: 40, borderRadius: radius.md, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 }}
                    >
                      <Ionicons name="receipt-outline" size={15} color={colors.text} />
                      <Text style={{ fontFamily: font.semibold, fontSize: 12, color: colors.text }}>Reprint bill</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => setReceipt({ orderId: order.id, template: 'token' })}
                      accessibilityRole="button"
                      style={{ flex: 1, height: 40, borderRadius: radius.md, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6 }}
                    >
                      <Ionicons name="ticket-outline" size={15} color={colors.text} />
                      <Text style={{ fontFamily: font.semibold, fontSize: 12, color: colors.text }}>Reprint token</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => router.push(`/(app)/order/${order.id}`)}
                      accessibilityRole="button"
                      style={{ flex: 0.8, height: 40, borderRadius: radius.md, backgroundColor: colors.text, alignItems: 'center', justifyContent: 'center' }}
                    >
                      <Text style={{ fontFamily: font.semibold, fontSize: 12, color: colors.card }}>Open</Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}
            </Card>
          );
        })}
      </View>

      {receipt ? <ReceiptSheet orderId={receipt.orderId} template={receipt.template} visible={!!receipt} onClose={() => setReceipt(null)} /> : null}
    </Screen>
  );
}

import { TextInput } from 'react-native';
