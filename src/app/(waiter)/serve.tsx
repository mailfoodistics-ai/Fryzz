import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ReceiptSheet } from '@/components/ReceiptSheet';
import { Badge, Button, Card, EmptyState, Header, Screen, SectionTitle, Sheet, Txt } from '@/components/ui';
import { readyTokens, serveToken, type LiveToken } from '@/data/kitchenFlow';
import { historyOrders } from '@/data/orders';
import { formatPaise } from '@/lib/money';
import { formatToken } from '@/lib/token';
import { useAuth } from '@/state/auth';
import { useSync } from '@/state/sync';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

export default function WaiterServeScreen() {
  const { colors } = useTheme();
  const user = useAuth((state) => state.user);
  const sync = useSync((state) => state.sync);
  const queryClient = useQueryClient();

  const ready = useQuery({ queryKey: ['readyTokens'], queryFn: readyTokens, refetchInterval: 4000 });
  const served = useQuery({ queryKey: ['servedToday'], queryFn: () => historyOrders({ limit: 15 }), refetchInterval: 15000 });

  const [selected, setSelected] = useState<LiveToken | null>(null);
  const [method, setMethod] = useState<'cash' | 'upi'>('cash');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [billFor, setBillFor] = useState<string | null>(null);

  const due = selected ? Math.max(0, selected.totalPaise - selected.paidPaise) : 0;

  const open = (token: LiveToken) => {
    setSelected(token);
    setMethod('cash');
    setError(null);
  };

  const serve = async () => {
    if (!user || !selected || busy) return;
    setBusy(true);
    setError(null);
    try {
      await serveToken(selected.id, due > 0 ? { method, amountPaise: due } : null, user);
      const orderId = selected.id;
      setSelected(null);
      setBillFor(orderId);
      await queryClient.invalidateQueries({ queryKey: ['readyTokens'] });
      await queryClient.invalidateQueries({ queryKey: ['liveTokens'] });
      await queryClient.invalidateQueries({ queryKey: ['servedToday'] });
      await queryClient.invalidateQueries({ queryKey: ['activeOrders'] });
      await queryClient.invalidateQueries({ queryKey: ['kitchenQueue'] });
      await queryClient.invalidateQueries({ queryKey: ['kitchenOrderBoard'] });
      await queryClient.invalidateQueries({ queryKey: ['summary'] });
      void sync();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not serve the token.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen padded scroll>
      <Header title="Serve" subtitle={ready.data?.length ? `${ready.data.length} ready` : 'Nothing ready now'} />

      {ready.data?.length === 0 ? (
        <EmptyState icon="checkmark-done-outline" title="No ready tokens" message="The kitchen sends a token to this list when the items are made." />
      ) : null}

      <View style={{ gap: spacing.sm }}>
        {(ready.data ?? []).map((token) => (
          <Card key={token.id}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <View style={{ width: 52, height: 52, borderRadius: radius.md, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: font.bold, fontSize: 19, color: colors.text }}>{formatToken(token.tokenNo)}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Txt variant="bodyStrong">Token {formatToken(token.tokenNo)}</Txt>
                <Txt variant="small" tone="muted">
                  {token.itemCount} {token.itemCount === 1 ? 'item' : 'items'} · {formatPaise(token.totalPaise)}
                </Txt>
              </View>
              <Badge
                label={token.paymentStatus === 'paid' ? 'Paid' : 'Payment due'}
                tone={token.paymentStatus === 'paid' ? 'success' : 'warning'}
                size="sm"
              />
            </View>
            <View style={{ marginTop: spacing.sm, gap: 3 }}>
              {token.items.map((item) => (
                <View key={item.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons name="checkmark-circle" size={14} color={colors.success} />
                  <Text style={{ fontFamily: font.regular, fontSize: 12, color: colors.text, flex: 1 }}>
                    {item.name} × {item.qty}
                  </Text>
                </View>
              ))}
            </View>
            <Button title="Serve and print bill" icon="checkmark-done" onPress={() => open(token)} style={{ marginTop: spacing.sm }} />
          </Card>
        ))}
      </View>

      <SectionTitle title="Served" action={<Txt variant="small" tone="muted">Last 15</Txt>} />
      <Card padded={false}>
        {(served.data ?? []).length === 0 ? (
          <View style={{ padding: spacing.lg }}>
            <Txt variant="small" tone="muted">No served tokens yet.</Txt>
          </View>
        ) : null}
        {(served.data ?? []).map((order, index) => (
          <Pressable
            key={order.id}
            onPress={() => setBillFor(order.id)}
            accessibilityRole="button"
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
            <Text style={{ fontFamily: font.semibold, fontSize: 14, color: colors.text, width: 44 }}>{formatToken(order.token_no)}</Text>
            <Txt variant="small" tone="muted" style={{ flex: 1 }}>
              {formatPaise(order.total_paise)} · {order.payment_status === 'paid' ? 'Paid' : 'Unpaid'}
            </Txt>
            <Ionicons name="print-outline" size={16} color={colors.textSecondary} />
          </Pressable>
        ))}
      </Card>

      <Sheet
        visible={!!selected}
        onClose={() => setSelected(null)}
        title={selected ? `Serve token ${formatToken(selected.tokenNo)}` : ''}
        footer={
          <Button
            title={busy ? 'Serving…' : due > 0 ? `Take ${formatPaise(due)} and serve` : 'Serve token'}
            icon="checkmark-done"
            size="lg"
            loading={busy}
            disabled={busy}
            onPress={() => void serve()}
          />
        }
      >
        {selected ? (
          <View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Txt variant="small" tone="muted">Total</Txt>
              <Txt variant="smallStrong">{formatPaise(selected.totalPaise)}</Txt>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
              <Txt variant="small" tone="muted">Paid already</Txt>
              <Txt variant="smallStrong">{formatPaise(selected.paidPaise)}</Txt>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
              <Txt variant="bodyStrong">To collect</Txt>
              <Txt variant="bodyStrong">{formatPaise(due)}</Txt>
            </View>

            {due > 0 ? (
              <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg }}>
                <Pressable
                  onPress={() => setMethod('cash')}
                  accessibilityRole="button"
                  style={{ flex: 1, borderRadius: radius.md, borderWidth: 1, borderColor: method === 'cash' ? colors.text : colors.border, backgroundColor: method === 'cash' ? colors.bgSecondary : colors.card, padding: spacing.md, alignItems: 'center', gap: 4 }}
                >
                  <Ionicons name="cash-outline" size={20} color={colors.text} />
                  <Txt variant="smallStrong">Cash</Txt>
                </Pressable>
                <Pressable
                  onPress={() => setMethod('upi')}
                  accessibilityRole="button"
                  style={{ flex: 1, borderRadius: radius.md, borderWidth: 1, borderColor: method === 'upi' ? colors.text : colors.border, backgroundColor: method === 'upi' ? colors.bgSecondary : colors.card, padding: spacing.md, alignItems: 'center', gap: 4 }}
                >
                  <Ionicons name="phone-portrait-outline" size={20} color={colors.text} />
                  <Txt variant="smallStrong">UPI</Txt>
                </Pressable>
              </View>
            ) : (
              <Txt variant="small" tone="success" style={{ marginTop: spacing.md }}>Payment is complete. Just serve.</Txt>
            )}

            {error ? (
              <Txt variant="small" tone="error" style={{ marginTop: spacing.sm }}>{error}</Txt>
            ) : null}
          </View>
        ) : null}
      </Sheet>

      {billFor ? (
        <ReceiptSheet
          orderId={billFor}
          template="bill"
          visible={!!billFor}
          autoPrint={false}
          onClose={() => setBillFor(null)}
        />
      ) : null}
    </Screen>
  );
}
