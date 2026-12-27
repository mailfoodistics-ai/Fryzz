import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Badge, Button, Card, Header, Screen, SectionTitle, Txt } from '@/components/ui';
import { kitchenQueue } from '@/data/kitchen';
import { finishToken } from '@/data/kitchenFlow';
import { formatPaise } from '@/lib/money';
import { formatToken } from '@/lib/token';
import { useAuth } from '@/state/auth';
import { useSync } from '@/state/sync';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

export default function KitchenScreen() {
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const user = useAuth((state) => state.user);
  const sync = useSync((state) => state.sync);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const queue = useQuery({ queryKey: ['kitchenQueue'], queryFn: kitchenQueue });

  const counts = useMemo(() => {
    const map = new Map<string, { name: string; qty: number }>();
    for (const row of queue.data ?? []) {
      const entry = map.get(row.name) ?? { name: row.name, qty: 0 };
      entry.qty += row.qty;
      map.set(row.name, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.qty - a.qty);
  }, [queue.data]);

  const orders = useMemo(() => {
    const map = new Map<string, { id: string; tokenNo: number; paid: boolean; total: number; items: { id: string; name: string; qty: number }[] }>();
    for (const row of queue.data ?? []) {
      const entry = map.get(row.order_id) ?? {
        id: row.order_id,
        tokenNo: row.token_no,
        paid: row.payment_status === 'paid',
        total: row.total_paise,
        items: [],
      };
      entry.items.push({ id: row.item_id, name: row.name, qty: row.qty });
      map.set(row.order_id, entry);
    }
    return Array.from(map.values()).sort((a, b) => a.tokenNo - b.tokenNo);
  }, [queue.data]);

  const deliver = async (orderId: string, paid: boolean) => {
    if (!user || busyId) return;
    setBusyId(orderId);
    setError(null);
    try {
      // Mark every item as made, so the waiter phone gets the ready token.
      await finishToken(orderId, user);
      await queryClient.invalidateQueries({ queryKey: ['kitchenQueue'] });
      await queryClient.invalidateQueries({ queryKey: ['activeOrders'] });
      await queryClient.invalidateQueries({ queryKey: ['openStats'] });
      await queryClient.invalidateQueries({ queryKey: ['summary'] });
      await queryClient.invalidateQueries({ queryKey: ['lowStock'] });
      void sync();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update the order.');
    } finally {
      setBusyId(null);
    }
  };

  const portions = counts.reduce((sum, row) => sum + row.qty, 0);

  return (
    <Screen padded scroll>
      <Header title="Kitchen" subtitle={portions ? `${portions} items to make` : 'All orders delivered'} />

      {error ? (
        <Txt variant="small" tone="error" style={{ marginTop: spacing.sm }}>
          {error}
        </Txt>
      ) : null}

      <SectionTitle title="To make" action={<Txt variant="small" tone="muted">{counts.length} item types</Txt>} />
      <Card>
        {counts.length === 0 ? <Txt variant="small" tone="muted">Nothing in the queue.</Txt> : null}
        {counts.map((row) => (
          <View key={row.name} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 7 }}>
            <Txt variant="bodyStrong">{row.name}</Txt>
            <View style={{ minWidth: 34, height: 26, borderRadius: 8, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }}>
              <Text style={{ fontFamily: font.bold, fontSize: 14, color: colors.text }}>{row.qty}</Text>
            </View>
          </View>
        ))}
      </Card>

      <SectionTitle title="Orders" action={<Txt variant="small" tone="muted">{orders.length} open</Txt>} />
      {orders.length === 0 ? (
        <Card>
          <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
            <Ionicons name="checkmark-circle-outline" size={20} color={colors.success} />
            <Txt variant="small" tone="muted" style={{ flex: 1 }}>
              No open orders. New bills appear here.
            </Txt>
          </View>
        </Card>
      ) : null}
      <View style={{ gap: spacing.sm }}>
        {orders.map((order) => (
          <Card key={order.id}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <View style={{ width: 40, height: 40, borderRadius: radius.pill, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: font.bold, fontSize: 15, color: colors.text }}>{formatToken(order.tokenNo)}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Txt variant="bodyStrong">Token {formatToken(order.tokenNo)}</Txt>
                <Txt variant="small" tone="muted">{formatPaise(order.total)}</Txt>
              </View>
              <Badge label={order.paid ? 'Paid' : 'Pay at end'} tone={order.paid ? 'success' : 'warning'} size="sm" />
            </View>

            <View style={{ marginTop: spacing.sm, gap: 4 }}>
              {order.items.map((item) => (
                <View key={item.id} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Txt variant="small">{item.name}</Txt>
                  <Text style={{ fontFamily: font.semibold, fontSize: 13, color: colors.text }}>×{item.qty}</Text>
                </View>
              ))}
            </View>

            <Button
              title="Done — hand over"
              icon="checkmark-done-outline"
              variant="dark"
              size="sm"
              style={{ marginTop: spacing.md }}
              loading={busyId === order.id}
              disabled={!!busyId}
              onPress={() => void deliver(order.id, order.paid)}
            />
          </Card>
        ))}
      </View>
    </Screen>
  );
}
