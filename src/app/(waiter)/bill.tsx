import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ReceiptSheet } from '@/components/ReceiptSheet';
import { Badge, Button, Card, EmptyState, Header, Screen, SectionTitle, Sheet, Txt } from '@/components/ui';
import { billToken, billTokens, type FlowToken } from '@/data/kitchenFlow';
import { historyOrders } from '@/data/orders';
import { prettyTime } from '@/lib/dates';
import { formatPaise } from '@/lib/money';
import { formatToken } from '@/lib/token';
import { useAuth } from '@/state/auth';
import { useSync } from '@/state/sync';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

/**
 * The waiter bill page. It shows the same token cards that the manager token
 * page had: token, items, total, paid and due. The waiter takes the money,
 * closes the bill and prints it.
 */
export default function WaiterBillScreen() {
  const { colors } = useTheme();
  const user = useAuth((state) => state.user);
  const sync = useSync((state) => state.sync);
  const queryClient = useQueryClient();

  const toBill = useQuery({ queryKey: ['billTokens'], queryFn: billTokens, refetchInterval: 4000 });
  const recent = useQuery({ queryKey: ['waiterRecentBills'], queryFn: () => historyOrders({ limit: 15 }), refetchInterval: 15000 });

  const [selected, setSelected] = useState<FlowToken | null>(null);
  const [method, setMethod] = useState<'cash' | 'upi'>('cash');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [billFor, setBillFor] = useState<string | null>(null);

  const due = selected ? Math.max(0, selected.totalPaise - selected.paidPaise) : 0;

  const open = (token: FlowToken) => {
    setSelected(token);
    setMethod('cash');
    setError(null);
  };

  const settle = async () => {
    if (!user || !selected || busy) return;
    setBusy(true);
    setError(null);
    try {
      const orderId = selected.id;
      await billToken(orderId, due > 0 ? { method, amountPaise: due } : null, user);
      setSelected(null);
      setBillFor(orderId);
      await queryClient.invalidateQueries({ queryKey: ['billTokens'] });
      await queryClient.invalidateQueries({ queryKey: ['serveTokens'] });
      await queryClient.invalidateQueries({ queryKey: ['liveTokens'] });
      await queryClient.invalidateQueries({ queryKey: ['waiterRecentBills'] });
      await queryClient.invalidateQueries({ queryKey: ['endedOrders'] });
      await queryClient.invalidateQueries({ queryKey: ['summary'] });
      void sync();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not close the bill.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen padded scroll>
      <Header title="Bill" subtitle={toBill.data?.length ? `${toBill.data.length} to bill` : 'Nothing to bill'} />

      {!toBill.isLoading && !(toBill.data ?? []).length ? (
        <EmptyState icon="cash-outline" title="No bill waiting" message="A served token comes here for the money." />
      ) : null}

      <View style={{ gap: spacing.md }}>
        {(toBill.data ?? []).map((token) => {
          const left = Math.max(0, token.totalPaise - token.paidPaise);
          return (
            <Card key={token.id} style={{ gap: spacing.sm }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <View style={{ width: 48, height: 48, borderRadius: radius.md, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontFamily: font.bold, fontSize: 18, color: colors.text }}>{formatToken(token.tokenNo)}</Text>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt variant="bodyStrong" numberOfLines={1}>Token {formatToken(token.tokenNo)}</Txt>
                  <Txt variant="small" tone="muted" numberOfLines={1}>
                    {token.itemCount} {token.itemCount === 1 ? 'item' : 'items'} · {prettyTime(token.createdAt)}
                  </Txt>
                </View>
                <Badge label={left > 0 ? 'Due' : 'Paid'} tone={left > 0 ? 'warning' : 'success'} size="sm" />
              </View>

              <View style={{ gap: 3 }}>
                {token.items.map((item) => (
                  <View key={item.id} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                    <Text style={{ fontFamily: font.medium, fontSize: 12, color: colors.text, flex: 1, minWidth: 0 }} numberOfLines={1}>
                      {item.qty} × {item.name}
                    </Text>
                    <Text style={{ fontFamily: font.medium, fontSize: 11, color: colors.textSecondary }}>
                      served {item.servedQty}/{item.qty}
                    </Text>
                  </View>
                ))}
              </View>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border }}>
                <View>
                  <Text style={{ fontFamily: font.regular, fontSize: 10, color: colors.textSecondary }}>TOTAL</Text>
                  <Text style={{ fontFamily: font.semibold, fontSize: 14, color: colors.text }}>{formatPaise(token.totalPaise)}</Text>
                </View>
                <View style={{ alignItems: 'center' }}>
                  <Text style={{ fontFamily: font.regular, fontSize: 10, color: colors.textSecondary }}>PAID</Text>
                  <Text style={{ fontFamily: font.semibold, fontSize: 14, color: colors.success }}>{formatPaise(token.paidPaise)}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={{ fontFamily: font.regular, fontSize: 10, color: colors.textSecondary }}>DUE</Text>
                  <Text style={{ fontFamily: font.bold, fontSize: 15, color: left > 0 ? colors.warning : colors.success }}>{formatPaise(left)}</Text>
                </View>
              </View>

              <Button
                title={left > 0 ? `Take ${formatPaise(left)} and bill` : 'Close and print bill'}
                icon="cash-outline"
                onPress={() => open(token)}
              />
            </Card>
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

      <Sheet
        visible={!!selected}
        onClose={() => setSelected(null)}
        title={selected ? `Bill token ${formatToken(selected.tokenNo)}` : ''}
        footer={
          <Button
            title={busy ? 'Closing…' : due > 0 ? `Take ${formatPaise(due)} and close` : 'Close the bill'}
            icon="checkmark-done"
            size="lg"
            loading={busy}
            disabled={busy}
            onPress={() => void settle()}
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
              <Txt variant="small" tone="success" style={{ marginTop: spacing.md }}>Payment is complete. Close and print.</Txt>
            )}

            {error ? <Txt variant="small" tone="error" style={{ marginTop: spacing.sm }}>{error}</Txt> : null}
          </View>
        ) : null}
      </Sheet>

      {billFor ? (
        <ReceiptSheet orderId={billFor} template="bill" visible={!!billFor} autoPrint={false} onClose={() => setBillFor(null)} />
      ) : null}
    </Screen>
  );
}
