import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ProductBrowser, type AddPayload } from '@/components/ProductBrowser';
import { ReceiptSheet } from '@/components/ReceiptSheet';
import { Badge, Button, Card, EmptyState, Header, IconButton, Screen, Sheet, Txt } from '@/components/ui';
import { activeOrderItems, activeOrders, appendItems, orderPayments, type Order, type OrderItem } from '@/data/orders';
import { portionProgressByItem } from '@/data/kitchen';
import { prettyTime } from '@/lib/dates';
import { formatPaise } from '@/lib/money';
import { formatToken } from '@/lib/token';
import { useAuth } from '@/state/auth';
import { useSync } from '@/state/sync';
import { useTheme } from '@/theme/ThemeContext';
import { font, spacing } from '@/theme/tokens';

/**
 * Live Orders - active customer tokens only.
 * Tap a token to add items or collect payment.
 */
export default function LiveOrdersScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const user = useAuth((state) => state.user);
  const sync = useSync((state) => state.sync);
  const [receipt, setReceipt] = useState<{ orderId: string; template: 'token' | 'bill' } | null>(null);
  const [sheetOrder, setSheetOrder] = useState<Order | null>(null);
  const [mode, setMode] = useState<'actions' | 'add'>('actions');
  const [busy, setBusy] = useState(false);
  const [addedCount, setAddedCount] = useState(0);
  const [addError, setAddError] = useState<string | null>(null);

  const orders = useQuery({ queryKey: ['activeOrders'], queryFn: activeOrders });
  const items = useQuery({ queryKey: ['activeOrderItems'], queryFn: activeOrderItems });
  const progress = useQuery({ queryKey: ['portionProgress'], queryFn: portionProgressByItem });
  const totals = useQuery({
    queryKey: ['liveOrderTotals'],
    queryFn: async () => {
      const active = await activeOrders();
      const map: Record<string, number> = {};
      for (const order of active) {
        const payments = await orderPayments(order.id);
        map[order.id] = payments.filter((payment) => payment.status === 'captured').reduce((sum, payment) => sum + payment.amount_paise, 0);
      }
      return map;
    },
  });

  const grouped = useMemo(() => {
    const map = new Map<string, OrderItem[]>();
    for (const item of items.data ?? []) {
      const list = map.get(item.order_id) ?? [];
      list.push(item);
      map.set(item.order_id, list);
    }
    return map;
  }, [items.data]);

  const sorted = useMemo(() => {
    const list = [...(orders.data ?? [])];
    list.sort((a, b) => (a.business_date === b.business_date ? a.token_no - b.token_no : a.business_date < b.business_date ? 1 : -1));
    return list;
  }, [orders.data]);

  const due = (order: Order) => Math.max(0, order.total_paise - order.paid_paise + order.refunded_paise);

  const refreshTokens = async () => {
    await queryClient.invalidateQueries({ queryKey: ['activeOrders'] });
    await queryClient.invalidateQueries({ queryKey: ['activeOrderItems'] });
    await queryClient.invalidateQueries({ queryKey: ['liveOrderTotals'] });
    await queryClient.invalidateQueries({ queryKey: ['portionProgress'] });
    await queryClient.invalidateQueries({ queryKey: ['kitchenBoard'] });
  };

  const handleAdd = async (payload: AddPayload) => {
    if (!sheetOrder || !user || busy) return;
    setBusy(true);
    setAddError(null);
    try {
      await appendItems(
        sheetOrder.id,
        [
          {
            menuItemId: payload.menuItemId,
            name: payload.name,
            qty: 1,
            unitPricePaise: payload.unitPricePaise,
            gstRate: payload.gstRate,
            variantName: payload.variantName,
            addons: payload.addons,
            notes: payload.notes,
          },
        ],
        user,
      );
      setAddedCount((count) => count + 1);
      await refreshTokens();
      void sync();
    } catch (e) {
      setAddError(e instanceof Error ? e.message : 'Could not add the item.');
    } finally {
      setBusy(false);
    }
  };

  const openOrder = (order: Order) => {
    setSheetOrder(order);
    setMode('actions');
    setAddedCount(0);
    setAddError(null);
  };

  const closeSheet = () => {
    setSheetOrder(null);
    setMode('actions');
    setAddedCount(0);
    setAddError(null);
  };

  return (
    <Screen padded scroll>
      <Header
        title="Live Orders"
        subtitle={`${sorted.length} active token${sorted.length === 1 ? '' : 's'} · oldest first`}
        right={
          <>
            <IconButton icon="flame-outline" label="Open kitchen" onPress={() => router.push('/kitchen')} />
            <IconButton icon="add" label="New bill" tone="brand" onPress={() => router.push('/billing')} />
          </>
        }
      />

      {sorted.length === 0 && !orders.isLoading ? (
        <EmptyState
          icon="ticket-outline"
          title="No active tokens"
          message="Create a pay-later token from Billing. It appears here until every item is handed over and the bill is settled."
          action={<Button title="New token" full={false} onPress={() => router.push({ pathname: '/billing', params: { mode: 'postpaid' } })} />}
        />
      ) : null}

      <View style={{ gap: spacing.sm }}>
        {sorted.map((order) => {
          const list = grouped.get(order.id) ?? [];
          const handedMap = progress.data ?? {};
          const outstanding = due(order);
          const added = list.filter((item) => new Date(item.created_at).getTime() > new Date(order.created_at).getTime() + 2000).length;
          const allHanded = list.length > 0 && list.every((item) => (handedMap[item.id]?.handed ?? 0) >= item.qty);
          const paid = totals.data?.[order.id] ?? order.paid_paise;
          return (
            <Card key={order.id} padded={false}>
              <Pressable
                onPress={() => openOrder(order)}
                accessibilityRole="button"
                accessibilityLabel={`Open actions for token ${formatToken(order.token_no)}`}
                style={({ pressed }) => ({ opacity: pressed ? 0.75 : 1 })}
              >
                <View style={{ flexDirection: 'row', alignItems: 'stretch' }}>
                  <View style={{ width: 80, alignItems: 'center', justifyContent: 'center', borderRightWidth: 1, borderRightColor: colors.border, paddingVertical: spacing.md }}>
                    <Text style={{ fontFamily: font.medium, fontSize: 9, letterSpacing: 1.2, color: colors.textSecondary }}>TOKEN</Text>
                    <Text style={{ fontFamily: font.bold, fontSize: 30, color: colors.text }}>{formatToken(order.token_no)}</Text>
                    <Text style={{ fontFamily: font.regular, fontSize: 10, color: colors.textSecondary }}>{prettyTime(order.created_at)}</Text>
                  </View>
                  <View style={{ flex: 1, padding: spacing.md }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <Badge label={order.payment_status.replace('_', ' ')} tone={order.payment_status === 'paid' ? 'success' : 'warning'} size="sm" />
                      {added > 0 ? <Badge label="+ items added" tone="neutral" size="sm" /> : null}
                      {allHanded ? <Badge label="all handed" tone="success" size="sm" /> : null}
                    </View>

                    <View style={{ marginTop: spacing.sm, gap: 3 }}>
                      {list.map((item) => {
                        const handed = handedMap[item.id]?.handed ?? 0;
                        const remaining = Math.max(0, item.qty - handed);
                        const isAdded = new Date(item.created_at).getTime() > new Date(order.created_at).getTime() + 2000;
                        return (
                          <View key={item.id} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                            <Text style={{ fontFamily: font.medium, fontSize: 13, color: remaining === 0 ? colors.textSecondary : colors.text, flex: 1 }} numberOfLines={1}>
                              {item.qty} × {item.name}
                              {isAdded ? '  (added)' : ''}
                            </Text>
                            {remaining === 0 ? (
                              <Text style={{ fontFamily: font.semibold, fontSize: 10, color: colors.success }}>HANDED</Text>
                            ) : (
                              <Text style={{ fontFamily: font.medium, fontSize: 10, color: colors.textSecondary }}>{remaining} to hand over</Text>
                            )}
                          </View>
                        );
                      })}
                      {list.length === 0 ? <Text style={{ fontFamily: font.regular, fontSize: 12, color: colors.textSecondary }}>No items on this token.</Text> : null}
                    </View>

                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.border }}>
                      <View>
                        <Text style={{ fontFamily: font.regular, fontSize: 10, color: colors.textSecondary }}>TOTAL</Text>
                        <Text style={{ fontFamily: font.semibold, fontSize: 14, color: colors.text, fontVariant: ['tabular-nums'] }}>{formatPaise(order.total_paise)}</Text>
                      </View>
                      <View style={{ alignItems: 'center' }}>
                        <Text style={{ fontFamily: font.regular, fontSize: 10, color: colors.textSecondary }}>PAID</Text>
                        <Text style={{ fontFamily: font.semibold, fontSize: 14, color: colors.success, fontVariant: ['tabular-nums'] }}>{formatPaise(paid)}</Text>
                      </View>
                      <View style={{ alignItems: 'flex-end' }}>
                        <Text style={{ fontFamily: font.regular, fontSize: 10, color: colors.textSecondary }}>DUE</Text>
                        <Text style={{ fontFamily: font.bold, fontSize: 15, color: outstanding > 0 ? colors.warning : colors.success, fontVariant: ['tabular-nums'] }}>
                          {formatPaise(outstanding)}
                        </Text>
                      </View>
                    </View>

                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, marginTop: spacing.sm }}>
                      <Ionicons name="add-circle-outline" size={13} color={colors.brandDark} />
                      <Text style={{ fontFamily: font.semibold, fontSize: 11, color: colors.brandDark }}>Tap to add items or collect payment</Text>
                    </View>
                  </View>
                </View>
              </Pressable>
            </Card>
          );
        })}
      </View>

      <Sheet
        visible={!!sheetOrder}
        onClose={closeSheet}
        title={sheetOrder ? (mode === 'add' ? `Add items · Token ${formatToken(sheetOrder.token_no)}` : `Token ${formatToken(sheetOrder.token_no)}`) : 'Token'}
        tall={mode === 'add'}
      >
        {sheetOrder && mode === 'actions' ? (
          <View style={{ gap: spacing.sm }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingBottom: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
              <View>
                <Txt variant="small" tone="muted">Bill total</Txt>
                <Txt variant="bodyStrong">{formatPaise(sheetOrder.total_paise)}</Txt>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Txt variant="small" tone="muted">Due now</Txt>
                <Txt variant="bodyStrong" tone={due(sheetOrder) > 0 ? 'warning' : 'success'}>{formatPaise(due(sheetOrder))}</Txt>
              </View>
            </View>

            <Button title="Add items to this token" icon="add" size="lg" onPress={() => setMode('add')} />
            <Button
              title={due(sheetOrder) > 0 ? `Collect payment · ${formatPaise(due(sheetOrder))}` : 'Open bill'}
              icon={due(sheetOrder) > 0 ? 'cash-outline' : 'receipt-outline'}
              variant="dark"
              onPress={() => {
                const target = sheetOrder;
                closeSheet();
                router.push(`/(app)/order/${target.id}`);
              }}
            />
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <Button
                title="Print token"
                icon="print-outline"
                variant="outline"
                style={{ flex: 1 }}
                onPress={() => {
                  const target = sheetOrder;
                  closeSheet();
                  setReceipt({ orderId: target.id, template: 'token' });
                }}
              />
              <Button
                title="Full token"
                icon="open-outline"
                variant="outline"
                style={{ flex: 1 }}
                onPress={() => {
                  const target = sheetOrder;
                  closeSheet();
                  router.push(`/(app)/order/${target.id}`);
                }}
              />
            </View>
          </View>
        ) : null}

        {sheetOrder && mode === 'add' ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, paddingBottom: spacing.sm }}>
              {addError ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                  <Ionicons name="alert-circle" size={16} color={colors.error} />
                  <Txt variant="small" tone="error" style={{ flex: 1 }}>{addError}</Txt>
                </View>
              ) : addedCount > 0 ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                  <Ionicons name="checkmark-circle" size={16} color={colors.success} />
                  <Txt variant="small" tone="success" style={{ flex: 1 }}>{addedCount} item{addedCount === 1 ? '' : 's'} added. The bill updates.</Txt>
                </View>
              ) : (
                <Txt variant="small" tone="muted" style={{ flex: 1 }}>Tap an item to add it to this token.</Txt>
              )}
              <Pressable onPress={() => setMode('actions')} accessibilityRole="button" hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Ionicons name="arrow-back" size={14} color={colors.brandDark} />
                <Txt variant="smallStrong" tone="brand">Done</Txt>
              </Pressable>
            </View>
            <ProductBrowser headerless={false} columns={2} onAdd={(payload) => void handleAdd(payload)} />
          </>
        ) : null}
      </Sheet>

      {receipt ? (
        <ReceiptSheet
          orderId={receipt.orderId}
          template={receipt.template}
          visible={!!receipt}
          onClose={() => {
            setReceipt(null);
            void refreshTokens();
            void sync();
          }}
        />
      ) : null}
    </Screen>
  );
}
