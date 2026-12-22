import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { ProductBrowser, type AddPayload } from '@/components/ProductBrowser';
import { ReceiptSheet } from '@/components/ReceiptSheet';
import { Button, Card, Chip, Divider, Field, Header, Screen, SectionTitle, Sheet, Txt } from '@/components/ui';
import {
  appendItems,
  cancelOrder,
  cancelOrderItem,
  closeOrder,
  getOrder,
  orderItems,
  orderPayments,
  recordPayment,
  refundOrder,
} from '@/data/orders';
import { getBusiness, getUpiSettings } from '@/data/settings';
import { handoverOrderItem, kitchenProgressForOrder } from '@/data/kitchen';
import { prettyDate, prettyTime } from '@/lib/dates';
import { buildUpiUri } from '@/lib/gst';
import { formatPaise, rupeesToPaise } from '@/lib/money';
import { formatToken } from '@/lib/token';
import { PERMISSIONS } from '@/lib/permissions';
import { useAuth } from '@/state/auth';
import { useSync } from '@/state/sync';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

export default function OrderDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const user = useAuth((state) => state.user);
  const can = useAuth((state) => state.can);
  const sync = useSync((state) => state.sync);

  const order = useQuery({ queryKey: ['order', id], queryFn: () => getOrder(id), enabled: !!id });
  const items = useQuery({ queryKey: ['order-items', id], queryFn: () => orderItems(id), enabled: !!id });
  const payments = useQuery({ queryKey: ['order-payments', id], queryFn: () => orderPayments(id), enabled: !!id });
  const kitchen = useQuery({ queryKey: ['kitchenProgress', id], queryFn: () => kitchenProgressForOrder(id), enabled: !!id });
  const business = useQuery({ queryKey: ['business'], queryFn: getBusiness });
  const upi = useQuery({ queryKey: ['upi'], queryFn: getUpiSettings });

  const [addOpen, setAddOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [refundOpen, setRefundOpen] = useState(false);
  const [amountText, setAmountText] = useState('');
  const [reference, setReference] = useState('');
  const [method, setMethod] = useState<'cash' | 'upi' | 'card'>('cash');
  const [finishMethod, setFinishMethod] = useState<'cash' | 'upi'>('cash');
  const [upiAccountId, setUpiAccountId] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [receipt, setReceipt] = useState<{ template: 'token' | 'bill'; autoPrint: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['kitchenProgress', id] });
    await queryClient.invalidateQueries({ queryKey: ['kitchenBoard'] });
    await queryClient.invalidateQueries({ queryKey: ['portionProgress'] });
    await queryClient.invalidateQueries({ queryKey: ['order', id] });
    await queryClient.invalidateQueries({ queryKey: ['order-items', id] });
    await queryClient.invalidateQueries({ queryKey: ['order-payments', id] });
    await queryClient.invalidateQueries({ queryKey: ['activeOrders'] });
    await queryClient.invalidateQueries({ queryKey: ['orders'] });
    await queryClient.invalidateQueries({ queryKey: ['lowStock'] });
    await queryClient.invalidateQueries({ queryKey: ['summary'] });
  };

  const run = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
      await refresh();
      void sync();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action failed.');
    } finally {
      setBusy(false);
    }
  };

  if (!order.data) {
    return (
      <Screen padded>
        <Header title="Order" onBack={() => router.back()} />
        <Txt variant="small" tone="muted" style={{ marginTop: spacing.xl }}>
          {order.isLoading ? 'Loading order…' : 'Order not found.'}
        </Txt>
      </Screen>
    );
  }

  const data = order.data;
  const remaining = Math.max(0, data.total_paise - data.paid_paise + data.refunded_paise);
  const editable = ['open', 'preparing', 'ready'].includes(data.status);

  return (
    <Screen padded scroll>
      <Header
        title={`Token ${formatToken(data.token_no)}`}
        subtitle={`${prettyDate(data.business_date)} · ${prettyTime(data.created_at)}`}
        onBack={() => router.back()}
      />

      <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md }}>
        {editable ? (
          <QuickAction icon="add" label="Add items" onPress={() => setAddOpen(true)} />
        ) : null}
        <QuickAction icon="receipt-outline" label="Print bill" onPress={() => setReceipt({ template: 'bill', autoPrint: false })} />
        <QuickAction icon="ticket-outline" label="Print token" onPress={() => setReceipt({ template: 'token', autoPrint: false })} />
        {editable && can(PERMISSIONS.ORDERS_CANCEL) ? (
          <QuickAction icon="close-circle-outline" label="Cancel token" tone="danger" onPress={() => { setReason(''); setCancelOpen(true); }} />
        ) : null}
      </View>

      {data.status === 'completed' ? (
        <Card style={{ marginTop: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <Ionicons name="checkmark-circle" size={22} color={colors.success} />
          <View style={{ flex: 1 }}>
            <Txt variant="bodyStrong">Paid and done</Txt>
            <Txt variant="small" tone="muted">{formatPaise(data.total_paise)} collected{data.invoice_no ? ` · ${data.invoice_no}` : ''}</Txt>
          </View>
        </Card>
      ) : null}

      {remaining > 0 && data.status !== 'cancelled' ? (
        <Card tone="brand" style={{ marginTop: spacing.md, alignItems: 'center' }}>
          <Text style={{ fontFamily: font.semibold, fontSize: 11, letterSpacing: 1.2, color: '#5A4215' }}>PAYMENT AWAITING</Text>
          {upi.data?.enabled && (upi.data.upiId || (upi.data?.accounts ?? []).length) ? (
            <>
            {(upi.data?.accounts ?? []).length > 1 ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginVertical: spacing.sm, justifyContent: 'center' }}>
                {(upi.data?.accounts ?? []).map((acc: any) => (
                  <Chip key={acc.id} label={acc.upiId} active={(upiAccountId ?? upi.data?.selectedId) === acc.id} onPress={() => setUpiAccountId(acc.id)} />
                ))}
              </View>
            ) : null}
            <View style={{ backgroundColor: '#FFFFFF', padding: spacing.sm, borderRadius: radius.md, marginTop: spacing.sm }}>
              <QRCode
                value={buildUpiUri({
                  upiId: ((upi.data?.accounts ?? []).find((a: any) => a.id === (upiAccountId ?? upi.data?.selectedId))?.upiId) ?? upi.data?.upiId ?? '',
                  merchantName: ((upi.data?.accounts ?? []).find((a: any) => a.id === (upiAccountId ?? upi.data?.selectedId))?.merchantName) || business.data?.name || 'FRYZ',
                  amountPaise: remaining,
                  reference: data.invoice_no ?? `T${data.token_no}`,
                })}
                size={156}
                color="#202321"
                backgroundColor="#FFFFFF"
              />
            </View>
            </>
          ) : null}
          <Text style={{ fontFamily: font.bold, fontSize: 26, color: '#202321', marginTop: spacing.sm }}>{formatPaise(remaining)}</Text>
          <Text style={{ fontFamily: font.regular, fontSize: 11, color: '#5A4215', textAlign: 'center', marginTop: 2 }}>
            Let the customer scan, then tap Paid when the money arrives.
          </Text>
          <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md, marginBottom: spacing.sm }}>
            <Chip label="Cash" active={finishMethod === 'cash'} onPress={() => setFinishMethod('cash')} />
            <Chip label="UPI" active={finishMethod === 'upi'} onPress={() => setFinishMethod('upi')} />
          </View>
          <View style={{ width: '100%' }}>
            <Button
              title={`Paid · ${formatPaise(remaining)} · mark as done`}
              icon="checkmark-circle-outline"
              variant="dark"
              size="lg"
              loading={busy}
              disabled={busy}
              onPress={() =>
                void run(async () => {
                  await recordPayment(data.id, { amountPaise: remaining, method: finishMethod }, user!);
                  await closeOrder(data.id, user!);
                  setReceipt({ template: 'bill', autoPrint: false });
                })
              }
            />
          </View>
        </Card>
      ) : null}

      <SectionTitle title="Items" />
      <Card>
        {(items.data ?? []).map((item) => {
          const progress = kitchen.data?.find((row) => row.order_item_id === item.id);
          const handed = progress?.handed_qty ?? 0;
          const allocated = progress?.allocated_qty ?? 0;
          return (
          <View key={item.id} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, gap: spacing.md }}>
            <View style={{ flex: 1 }}>
              <Txt variant="bodyStrong">
                {item.qty} × {item.name}
              </Txt>
              {item.variant_name ? <Txt variant="small" tone="muted">{item.variant_name}</Txt> : null}
              {item.notes ? <Txt variant="small" tone="brand">{item.notes}</Txt> : null}
              {editable && progress ? (
                <Txt variant="small" tone={handed >= item.qty ? 'success' : allocated > 0 ? 'brand' : 'muted'}>
                  {handed >= item.qty
                    ? 'Handed over to customer'
                    : `${handed}/${item.qty} handed${allocated > 0 ? ` · ${allocated} ready at counter` : ' · in kitchen queue'}`}
                </Txt>
              ) : null}
              {editable && handed === 0 && can(PERMISSIONS.ORDERS_CANCEL) ? (
                <Pressable
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() =>
                    Alert.alert('Remove item', `Remove ${item.qty} × ${item.name} from this token?`, [
                      { text: 'Keep', style: 'cancel' },
                      { text: 'Remove', style: 'destructive', onPress: () => void run(() => cancelOrderItem(item.id, 'Removed at counter', user!)) },
                    ])
                  }
                >
                  <Txt variant="small" tone="error" style={{ marginTop: 2 }}>Remove item</Txt>
                </Pressable>
              ) : null}
            </View>
            <View style={{ alignItems: 'flex-end', gap: 4 }}>
              <Txt variant="bodyStrong">{formatPaise(item.line_total_paise)}</Txt>
              {editable && allocated > 0 && handed + allocated < item.qty ? (
                <Pressable
                  onPress={() => void run(() => handoverOrderItem(item.id, user!))}
                  accessibilityRole="button"
                  hitSlop={6}
                  style={{ backgroundColor: colors.text, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4 }}
                >
                  <Text style={{ fontFamily: font.semibold, fontSize: 10, color: colors.card }}>HAND OVER {allocated}</Text>
                </Pressable>
              ) : null}
              {editable && allocated > 0 && handed + allocated >= item.qty ? (
                <Pressable
                  onPress={() => void run(() => handoverOrderItem(item.id, user!))}
                  accessibilityRole="button"
                  hitSlop={6}
                  style={{ backgroundColor: colors.brand, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 4 }}
                >
                  <Text style={{ fontFamily: font.semibold, fontSize: 10, color: '#202321' }}>HAND OVER {allocated}</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
          );
        })}
        <Divider style={{ marginVertical: spacing.sm }} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Txt variant="small" tone="muted">Subtotal</Txt>
          <Txt variant="small">{formatPaise(data.subtotal_paise)}</Txt>
        </View>
        {data.discount_paise > 0 ? (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 }}>
            <Txt variant="small" tone="muted">Discount</Txt>
            <Txt variant="small" tone="error">-{formatPaise(data.discount_paise)}</Txt>
          </View>
        ) : null}
        {data.tax_paise > 0 ? (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 }}>
            <Txt variant="small" tone="muted">GST</Txt>
            <Txt variant="small">{formatPaise(data.tax_paise)}</Txt>
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
          <Txt variant="bodyStrong">Total</Txt>
          <Txt variant="bodyStrong">{formatPaise(data.total_paise)}</Txt>
        </View>
        {remaining > 0 ? (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 }}>
            <Txt variant="smallStrong" tone="warning">Balance due</Txt>
            <Txt variant="smallStrong" tone="warning">{formatPaise(remaining)}</Txt>
          </View>
        ) : null}
      </Card>

      <SectionTitle title="Payments" />
      <Card>
        {(payments.data ?? []).length === 0 ? <Txt variant="small" tone="muted">No payment recorded yet.</Txt> : null}
        {(payments.data ?? []).map((payment) => (
          <View key={payment.id} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5 }}>
            <View>
              <Txt variant="smallStrong">{payment.method === 'refund' ? 'Refund' : payment.method.toUpperCase()}</Txt>
              <Txt variant="small" tone="muted">
                {prettyTime(payment.created_at)}
                {payment.reference ? ` · ${payment.reference}` : ''}
              </Txt>
            </View>
            <Txt variant="smallStrong" tone={payment.amount_paise < 0 ? 'error' : 'default'}>
              {formatPaise(payment.amount_paise)}
            </Txt>
          </View>
        ))}
        {remaining > 0 && data.status !== 'cancelled' ? (
                      <Button title="Record a part payment" icon="cash-outline" variant="outline" onPress={() => { setAmountText(String(remaining / 100)); setPayOpen(true); }} style={{ marginTop: spacing.sm }} />
        ) : null}
      </Card>

      <View style={{ gap: spacing.sm, marginTop: spacing.lg }}>
        {editable ? (
          <Button
            title="Complete order & print bill"
            icon="checkmark-done-outline"
            variant="dark"
            disabled={busy}
            onPress={() =>
              void run(async () => {
                await closeOrder(data.id, user!);
                setReceipt({ template: 'bill', autoPrint: false });
              })
            }
          />
        ) : (
          <>
            <Button title="View final bill" icon="receipt-outline" onPress={() => setReceipt({ template: 'bill', autoPrint: false })} />
            {data.paid_paise - data.refunded_paise > 0 && can(PERMISSIONS.REFUNDS_APPROVE) ? (
              <Button title="Refund" icon="return-down-back-outline" variant="outline" onPress={() => { setAmountText(String((data.paid_paise - data.refunded_paise) / 100)); setRefundOpen(true); }} />
            ) : null}
          </>
        )}
      </View>

      {error ? (
        <Txt variant="small" tone="error" style={{ marginTop: spacing.sm }}>
          {error}
        </Txt>
      ) : null}

      <Sheet visible={addOpen} onClose={() => setAddOpen(false)} title="Add items to token" tall>
        <ProductBrowser
          headerless={false}
          columns={2}
          onAdd={(payload: AddPayload) => {
            void run(async () => {
              await appendItems(data.id, [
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
              ], user!);
            });
          }}
        />
      </Sheet>

      <Sheet visible={payOpen} onClose={() => setPayOpen(false)} title="Record payment">
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: spacing.md }}>
          <Txt variant="small" tone="muted">Balance due</Txt>
          <Txt variant="bodyStrong">{formatPaise(remaining)}</Txt>
        </View>
        <Txt variant="smallStrong" style={{ marginBottom: spacing.sm }}>Method</Txt>
        <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md }}>
          <Chip label="Cash" active={method === 'cash'} onPress={() => setMethod('cash')} />
          <Chip label="UPI" active={method === 'upi'} onPress={() => setMethod('upi')} />
          <Chip label="Card" active={method === 'card'} onPress={() => setMethod('card')} />
        </View>
        {method === 'upi' && upi.data?.enabled ? (
          <Card tone="brand" style={{ alignItems: 'center', marginBottom: spacing.md }}>
            <Text style={{ fontFamily: font.semibold, fontSize: 11, letterSpacing: 1.2, color: '#5A4215' }}>SCAN TO PAY</Text>
            {(upi.data?.accounts ?? []).length > 1 ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginVertical: spacing.sm, justifyContent: 'center' }}>
                {(upi.data?.accounts ?? []).map((acc: any) => (
                  <Chip key={acc.id} label={acc.upiId} active={(upiAccountId ?? upi.data?.selectedId) === acc.id} onPress={() => setUpiAccountId(acc.id)} />
                ))}
              </View>
            ) : null}
            <View style={{ backgroundColor: '#FFFFFF', padding: 8, borderRadius: 12, marginVertical: spacing.sm }}>
              <QRCode
                value={buildUpiUri({ upiId: ((upi.data?.accounts ?? []).find((a: any) => a.id === (upiAccountId ?? upi.data?.selectedId))?.upiId) ?? upi.data?.upiId ?? '', merchantName: ((upi.data?.accounts ?? []).find((a: any) => a.id === (upiAccountId ?? upi.data?.selectedId))?.merchantName) || business.data?.name || 'FRYZ', amountPaise: rupeesToPaise(amountText || String(remaining / 100)), reference: `T${data.token_no}${data.business_date.replace(/-/g, '')}` })}
                size={150}
                color="#202321"
                backgroundColor="#FFFFFF"
              />
            </View>
            <Txt variant="small" tone="muted">Confirm only after the payment is received.</Txt>
          </Card>
        ) : null}
        <Field label="Amount (₹)" value={amountText} onChangeText={setAmountText} keyboardType="decimal-pad" />
        <Field label="Reference (optional)" value={reference} onChangeText={setReference} placeholder="UPI reference or note" />
        <Button
          title="Save payment"
          icon="checkmark"
          disabled={busy}
          onPress={() =>
            void run(async () => {
              const amount = rupeesToPaise(amountText);
              if (amount <= 0) throw new Error('Enter an amount greater than zero.');
              await recordPayment(data.id, { amountPaise: amount, method, reference: reference || null }, user!);
              setPayOpen(false);
            })
          }
        />
      </Sheet>

      <Sheet visible={cancelOpen} onClose={() => setCancelOpen(false)} title="Cancel order">
        <Txt variant="small" tone="muted" style={{ marginBottom: spacing.md }}>
          Stock used by this order is returned to inventory. The token stays closed forever.
        </Txt>
        <Field label="Reason" value={reason} onChangeText={setReason} placeholder="Customer left, wrong item…" multiline />
        <Button
          title="Cancel order"
          variant="danger"
          disabled={busy}
          onPress={() =>
            void run(async () => {
              await cancelOrder(data.id, reason, user!);
              setCancelOpen(false);
            })
          }
        />
      </Sheet>

      <Sheet visible={refundOpen} onClose={() => setRefundOpen(false)} title="Refund">
        <Txt variant="small" tone="muted" style={{ marginBottom: spacing.md }}>
          Refunds are audited. The invoice stays unchanged; an adjustment is recorded.
        </Txt>
        <Field label="Refund amount (₹)" value={amountText} onChangeText={setAmountText} keyboardType="decimal-pad" />
        <Field label="Reason" value={reason} onChangeText={setReason} placeholder="Wrong item delivered" />
        <Button
          title="Confirm refund"
          variant="danger"
          disabled={busy}
          onPress={() =>
            void run(async () => {
              await refundOrder(data.id, rupeesToPaise(amountText), reason, user!);
              setRefundOpen(false);
            })
          }
        />
      </Sheet>

      {receipt ? (
        <ReceiptSheet
          orderId={data.id}
          template={receipt.template}
          visible={!!receipt}
          autoPrint={receipt.autoPrint}
          onClose={() => setReceipt(null)}
        />
      ) : null}
    </Screen>
  );
}

function QuickAction({
  icon,
  label,
  onPress,
  tone = 'default',
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  tone?: 'default' | 'danger';
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 74,
        backgroundColor: colors.card,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: colors.border,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        paddingVertical: spacing.sm,
        paddingHorizontal: 4,
        opacity: pressed ? 0.75 : 1,
      })}
    >
      <Ionicons name={icon} size={20} color={tone === 'danger' ? colors.error : colors.brandDark} />
      <Text style={{ fontFamily: font.semibold, fontSize: 11, color: tone === 'danger' ? colors.error : colors.text, textAlign: 'center' }} numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
}
