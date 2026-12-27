import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { BrandMark } from '@/components/BrandMark';
import { ProductBrowser, type AddPayload } from '@/components/ProductBrowser';
import { ReceiptSheet } from '@/components/ReceiptSheet';
import { Badge, Button, Card, Chip, Divider, Field, IconButton, Screen, Sheet, Txt } from '@/components/ui';
import { createOrder, type Order } from '@/data/orders';
import { getBusiness, getGstSettings, getPrinterSettings, getUpiSettings } from '@/data/settings';
import { buildUpiUri } from '@/lib/gst';
import { formatPaise, rupeesToPaise } from '@/lib/money';
import { formatToken } from '@/lib/token';
import { cartTotals, useCart } from '@/state/cart';
import { useAuth } from '@/state/auth';
import { useSync } from '@/state/sync';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

type Step = 'items' | 'choose' | 'pay';

export default function BillingScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const isTablet = width >= 820;
  const user = useAuth((state) => state.user);
  const sync = useSync((state) => state.sync);
  const queryClient = useQueryClient();

  const lines = useCart((state) => state.lines);
  const add = useCart((state) => state.add);
  const increment = useCart((state) => state.increment);
  const decrement = useCart((state) => state.decrement);
  const remove = useCart((state) => state.remove);
  const clear = useCart((state) => state.clear);

  const gst = useQuery({ queryKey: ['gst'], queryFn: getGstSettings });
  const business = useQuery({ queryKey: ['business'], queryFn: getBusiness });
  const upi = useQuery({ queryKey: ['upi'], queryFn: getUpiSettings });
  const printer = useQuery({ queryKey: ['printer'], queryFn: getPrinterSettings });

  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [step, setStep] = useState<Step>('choose');
  const [method, setMethod] = useState<'cash' | 'upi'>('cash');
  const [upiAccountId, setUpiAccountId] = useState<string | null>(null);
  const [receivedText, setReceivedText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [placing, setPlacing] = useState(false);
  const [created, setCreated] = useState<Order | null>(null);
  const [successOpen, setSuccessOpen] = useState(false);
  const [receipt, setReceipt] = useState<{ orderId: string; template: 'token' | 'bill'; autoPrint: boolean } | null>(null);

  const gstEnabled = !!gst.data?.enabled;
  const inclusive = !!gst.data?.inclusive;
  const totals = useMemo(() => cartTotals(lines, 0, gstEnabled, inclusive), [lines, gstEnabled, inclusive]);
  const itemCount = lines.reduce((sum, line) => sum + line.qty, 0);
  const upiReference = useMemo(() => `FRY${String(Date.now()).slice(-7)}`, [checkoutOpen]);
  const cashAmount = rupeesToPaise(receivedText || '');

  const onAdd = (payload: AddPayload) => {
    add({ ...payload, qty: 1 });
    if (!isTablet) setCartOpen(false);
  };

  const openCheckout = () => {
    if (!lines.length) return;
    setError(null);
    setStep('choose');
    setMethod(upi.data?.upiId ? 'upi' : 'cash');
    setReceivedText('');
    setCheckoutOpen(true);
    setCartOpen(false);
  };

  const placeOrder = async (payNow: boolean) => {
    if (!user || placing) return;
    setPlacing(true);
    setError(null);
    try {
      if (payNow && method === 'cash' && receivedText && cashAmount < totals.totalPaise) {
        throw new Error('Cash received is less than the total. Choose Pay at end or enter the full amount.');
      }
      const orderLines = lines.map((line) => ({
        menuItemId: line.menuItemId,
        name: line.name,
        qty: line.qty,
        unitPricePaise: line.unitPricePaise,
        gstRate: line.gstRate,
        variantName: line.variantName,
        addons: line.addons,
        notes: line.notes,
      }));

      const order = await createOrder({
        lines: orderLines,
        workflow: payNow ? 'immediate' : 'postpaid',
        keepOpen: true,
        payment: payNow
          ? { method, amountPaise: totals.totalPaise, reference: method === 'upi' ? upiReference : null }
          : null,
        customerName: null,
        notes: null,
        actor: user,
      });

      setCreated(order);
      clear();
      setCheckoutOpen(false);
      if (payNow) {
        // Pay now prints the full bill with the token. Pay at end stays the same.
        setSuccessOpen(false);
        setReceipt({ orderId: order.id, template: 'bill', autoPrint: true });
      } else {
        setSuccessOpen(true);
      }
      await queryClient.invalidateQueries({ queryKey: ['activeOrders'] });
      await queryClient.invalidateQueries({ queryKey: ['kitchenQueue'] });
      await queryClient.invalidateQueries({ queryKey: ['openStats'] });
      void sync();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save the bill.');
    } finally {
      setPlacing(false);
    }
  };

  const orderSummary = (
    <View style={{ flex: 1 }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 12 }}>
        {lines.length === 0 ? (
          <View style={{ alignItems: 'center', paddingVertical: spacing.xl }}>
            <Ionicons name="receipt-outline" size={28} color={colors.textSecondary} />
            <Txt variant="bodyStrong" style={{ marginTop: spacing.sm }}>
              Cart is empty
            </Txt>
            <Txt variant="small" tone="muted" align="center">
              Tap a menu item to start a bill.
            </Txt>
          </View>
        ) : null}
        {lines.map((line) => (
          <View key={line.key} style={{ paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <View style={{ flex: 1 }}>
                <Txt variant="bodyStrong" numberOfLines={2}>
                  {line.name}
                </Txt>
                <Txt variant="small" tone="muted">
                  {formatPaise(line.unitPricePaise)}
                </Txt>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}>
                <Pressable
                  onPress={() => decrement(line.key)}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove one ${line.name}`}
                  style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Ionicons name="remove" size={16} color={colors.text} />
                </Pressable>
                <Text style={{ width: 28, textAlign: 'center', fontFamily: font.semibold, fontSize: 14, color: colors.text }}>{line.qty}</Text>
                <Pressable
                  onPress={() => increment(line.key)}
                  accessibilityRole="button"
                  accessibilityLabel={`Add one ${line.name}`}
                  style={{ width: 32, height: 32, borderRadius: 8, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Ionicons name="add" size={16} color={colors.text} />
                </Pressable>
              </View>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
              <Pressable onPress={() => remove(line.key)} accessibilityRole="button" hitSlop={6}>
                <Text style={{ fontFamily: font.medium, fontSize: 11, color: colors.error }}>Remove</Text>
              </Pressable>
              <Text style={{ fontFamily: font.semibold, fontSize: 13, color: colors.text }}>{formatPaise(line.unitPricePaise * line.qty)}</Text>
            </View>
          </View>
        ))}
        {lines.length ? (
          <View style={{ marginTop: spacing.md, gap: 4 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Txt variant="small" tone="muted">Subtotal</Txt>
              <Txt variant="small">{formatPaise(totals.subtotalPaise)}</Txt>
            </View>
            {gstEnabled ? (
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Txt variant="small" tone="muted">GST</Txt>
                <Txt variant="small">{formatPaise(totals.taxPaise)}</Txt>
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
              <Txt variant="bodyStrong">Total</Txt>
              <Txt variant="bodyStrong">{formatPaise(totals.totalPaise)}</Txt>
            </View>
          </View>
        ) : null}
      </ScrollView>
      {isTablet ? (
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button title="Clear" variant="outline" onPress={() => clear()} style={{ flex: 1 }} size="sm" />
          <Button title="Pay" onPress={openCheckout} disabled={!lines.length} style={{ flex: 2 }} size="sm" />
        </View>
      ) : null}
    </View>
  );

  return (
    <Screen padded={false} edges={['top']}>
      <View style={{ flex: 1, flexDirection: isTablet ? 'row' : 'column' }}>
        <View style={{ flex: 1, paddingHorizontal: spacing.lg, paddingTop: spacing.md }}>
          <View
            style={{
              minHeight: 64,
              marginHorizontal: -spacing.lg,
              marginTop: -spacing.md,
              marginBottom: spacing.md,
              paddingHorizontal: spacing.lg,
              paddingVertical: spacing.sm,
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.md,
              backgroundColor: colors.card,
              borderBottomWidth: 1,
              borderBottomColor: colors.border,
            }}
          >
            <BrandMark size={40} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: font.semibold, fontSize: 19, lineHeight: 24, letterSpacing: -0.3, color: colors.text }}>New bill</Text>
              <Text style={{ fontFamily: font.medium, fontSize: 12, color: colors.textSecondary }} numberOfLines={1}>
                {business.data?.cart_name ?? business.data?.name ?? 'FRYZ'}
              </Text>
            </View>
            <IconButton icon="receipt-outline" label="Open live orders" onPress={() => router.push((user?.role === 'waiter' ? '/tokens' : '/orders') as never)} size={46} />
          </View>
          <ProductBrowser
            onAdd={onAdd}
            columns={isTablet ? 3 : 2}
            cartQty={(id) => lines.filter((l) => l.menuItemId === id).reduce((s, l) => s + l.qty, 0)}
            onIncrementQty={(id) => {
              const line = lines.find((l) => l.menuItemId === id);
              if (line) increment(line.key);
            }}
            onDecrementQty={(id) => {
              const line = lines.find((l) => l.menuItemId === id);
              if (line) decrement(line.key);
            }}
          />
        </View>

        {isTablet ? (
          <View style={{ width: 380, backgroundColor: colors.card, borderLeftWidth: 1, borderLeftColor: colors.border, padding: spacing.lg }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm }}>
              <Text style={{ fontFamily: font.semibold, fontSize: 16, color: colors.text }}>Current bill</Text>
              <Badge label={`${itemCount} items`} tone="neutral" />
            </View>
            {orderSummary}
          </View>
        ) : (
          <View style={{ position: 'absolute', left: 0, right: 0, bottom: spacing.md, paddingHorizontal: spacing.lg }}>
            <View
              style={{
                backgroundColor: lines.length ? colors.text : colors.bgSecondary,
                borderRadius: radius.xl,
                paddingVertical: spacing.sm,
                flexDirection: 'row',
                alignItems: 'center',
                gap: spacing.sm,
                paddingLeft: spacing.md,
                paddingRight: spacing.sm,
                elevation: lines.length ? 6 : 2,
                shadowColor: '#000000',
                shadowOpacity: lines.length ? 0.14 : 0.06,
                shadowRadius: 10,
                shadowOffset: { width: 0, height: 4 },
              }}
            >
              <Pressable
                onPress={() => setCartOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={`Review current bill, ${itemCount} ${itemCount === 1 ? 'item' : 'items'}, ${formatPaise(totals.totalPaise)}`}
                android_ripple={{ color: colors.darkCard, borderless: false }}
                style={({ pressed }) => ({ flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.md, opacity: pressed ? 0.88 : 1 })}
              >
                <View style={{ width: 40, height: 40, borderRadius: radius.md, backgroundColor: lines.length ? colors.brand : colors.border, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name="cart" size={19} color="#202321" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: font.semibold, fontSize: 14, color: lines.length ? colors.card : colors.text }}>
                    {lines.length ? `${itemCount} ${itemCount === 1 ? 'item' : 'items'} · ${formatPaise(totals.totalPaise)}` : 'Cart is empty'}
                  </Text>
                  <Text style={{ fontFamily: font.regular, fontSize: 11, color: lines.length ? '#B9BDB6' : colors.textSecondary }}>
                    {lines.length ? 'Review your bill' : 'Tap to browse the menu'}
                  </Text>
                </View>
              </Pressable>
              {lines.length ? (
                <Pressable
                  onPress={openCheckout}
                  accessibilityRole="button"
                  accessibilityLabel={`Proceed to payment, ${formatPaise(totals.totalPaise)}`}
                  android_ripple={{ color: '#F3B956', borderless: false }}
                  style={({ pressed }) => ({ backgroundColor: colors.brand, borderRadius: radius.md, paddingHorizontal: spacing.lg, height: 44, justifyContent: 'center', opacity: pressed ? 0.88 : 1, elevation: 2 })}
                >
                  <Text style={{ fontFamily: font.semibold, fontSize: 13, color: '#202321' }}>Pay</Text>
                </Pressable>
              ) : null}
            </View>
          </View>
        )}
      </View>

      <Sheet
        visible={cartOpen}
        onClose={() => setCartOpen(false)}
        title="Current bill"
        tall
        footer={
          <View style={{ gap: spacing.sm }}>
            <Button title="Clear" variant="outline" size="sm" onPress={() => clear()} disabled={!lines.length} />
            <Button title={`Continue · ${formatPaise(totals.totalPaise)}`} onPress={openCheckout} disabled={!lines.length} size="lg" />
          </View>
        }
      >
        {orderSummary}
      </Sheet>

      <Sheet
        visible={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        title={step === 'pay' ? 'Pay now' : 'Payment'}
        tall
        footer={
          step === 'pay' ? (
            <Button
              title={
                method === 'upi'
                  ? `Confirm UPI payment · ${formatPaise(totals.totalPaise)}`
                  : `Confirm cash · ${formatPaise(receivedText ? cashAmount : totals.totalPaise)}`
              }
              icon="checkmark-circle-outline"
              size="lg"
              onPress={() => void placeOrder(true)}
              loading={placing}
              disabled={placing}
            />
          ) : undefined
        }
      >
        <Card style={{ marginBottom: spacing.md }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Txt variant="small" tone="muted">Items</Txt>
            <Txt variant="smallStrong">{itemCount}</Txt>
          </View>
          <Divider style={{ marginVertical: spacing.sm }} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Txt variant="h3">Total</Txt>
            <Txt variant="h3">{formatPaise(totals.totalPaise)}</Txt>
          </View>
        </Card>

        {step === 'choose' ? (
          <View style={{ gap: spacing.sm }}>
            <Button title="Pay now" icon="card-outline" size="lg" onPress={() => setStep('pay')} />
            <Button
              title="Pay at end"
              icon="time-outline"
              size="lg"
              variant="outline"
              loading={placing}
              disabled={placing}
              onPress={() => void placeOrder(false)}
            />
            <Txt variant="small" tone="muted" align="center" style={{ marginTop: spacing.sm }}>
              Pay now goes to the kitchen. Pay at end sends the bill to the kitchen and shows it in Payments awaiting.
            </Txt>
          </View>
        ) : (
          <>
            <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md }}>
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
                <Ionicons name="qr-code-outline" size={20} color={colors.text} />
                <Txt variant="smallStrong">UPI</Txt>
              </Pressable>
            </View>

            {method === 'upi' ? (
              (() => {
                const accounts = upi.data?.accounts ?? [];
                const selected = accounts.find((a: any) => a.id === (upiAccountId ?? upi.data?.selectedId));
                const upiId = selected?.upiId ?? upi.data?.upiId ?? '';
                if (!upiId) {
                  return (
                    <Card tone="brand" style={{ marginBottom: spacing.md }}>
                      <Text style={{ fontFamily: font.semibold, fontSize: 11, letterSpacing: 1.2, color: '#5A4215' }}>UPI</Text>
                      <Text style={{ fontFamily: font.regular, fontSize: 12, color: '#5A4215', marginTop: 4 }}>
                        No UPI ID is saved on this phone yet. Ask the owner to add it in Settings → Payments. You can still
                        take the money on UPI and mark this bill as paid.
                      </Text>
                    </Card>
                  );
                }
                return (
                  <Card tone="brand" style={{ alignItems: 'center', marginBottom: spacing.md }}>
                    <Text style={{ fontFamily: font.semibold, fontSize: 11, letterSpacing: 1.2, color: '#5A4215' }}>SCAN TO PAY</Text>
                    {accounts.length > 1 ? (
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginVertical: spacing.sm, justifyContent: 'center' }}>
                        {accounts.map((acc: any) => (
                          <Chip key={acc.id} label={acc.upiId} active={(upiAccountId ?? upi.data?.selectedId) === acc.id} onPress={() => setUpiAccountId(acc.id)} />
                        ))}
                      </View>
                    ) : null}
                    <View style={{ backgroundColor: '#FFFFFF', padding: spacing.sm, borderRadius: radius.md, marginVertical: spacing.sm }}>
                      <QRCode
                        value={buildUpiUri({
                          upiId,
                          merchantName: selected?.merchantName || upi.data?.merchantName || business.data?.name || 'FRYZ',
                          amountPaise: totals.totalPaise,
                          reference: upiReference,
                        })}
                        size={168}
                        color="#202321"
                        backgroundColor="#FFFFFF"
                      />
                    </View>
                    <Text style={{ fontFamily: font.bold, fontSize: 20, color: '#202321' }}>{formatPaise(totals.totalPaise)}</Text>
                    <Text style={{ fontFamily: font.bold, fontSize: 13, color: '#202321', marginTop: 4 }}>{upiId}</Text>
                    <Text style={{ fontFamily: font.regular, fontSize: 11, color: '#5A4215', marginTop: 2 }}>Ref {upiReference}</Text>
                  </Card>
                );
              })()
            ) : (
              <Field
                label="Cash received (₹)"
                value={receivedText}
                onChangeText={setReceivedText}
                keyboardType="decimal-pad"
                placeholder={String(totals.totalPaise / 100)}
                hint={receivedText && cashAmount > totals.totalPaise ? `Change ${formatPaise(cashAmount - totals.totalPaise)}` : undefined}
              />
            )}

            <Pressable onPress={() => setStep('choose')} accessibilityRole="button" hitSlop={6} style={{ alignItems: 'center', paddingVertical: spacing.sm }}>
              <Txt variant="small" tone="muted">Back to payment options</Txt>
            </Pressable>
          </>
        )}

        {error ? (
          <Txt variant="small" tone="error" align="center" style={{ marginTop: spacing.sm }}>
            {error}
          </Txt>
        ) : null}
      </Sheet>

      <Sheet visible={successOpen} onClose={() => setSuccessOpen(false)} title="Bill saved">
        {created ? (
          <View style={{ alignItems: 'center' }}>
            <Text style={{ fontFamily: font.medium, fontSize: 11, letterSpacing: 2, color: colors.textSecondary }}>TOKEN</Text>
            <Text style={{ fontFamily: font.bold, fontSize: 64, lineHeight: 70, color: colors.text }}>{formatToken(created.token_no)}</Text>
            <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md }}>
              <Badge label={created.payment_status === 'paid' ? 'Paid' : 'Pay at end'} tone={created.payment_status === 'paid' ? 'success' : 'warning'} />
              <Badge label="In kitchen" tone="brand" />
            </View>
            <Txt variant="h2">{formatPaise(created.total_paise)}</Txt>
            <Txt variant="small" tone="muted" align="center" style={{ marginTop: 4 }}>
              {created.payment_status === 'paid'
                ? 'Payment done. The kitchen can start now.'
                : 'The kitchen can start now. Collect payment from Payments awaiting on Home.'}
            </Txt>
            <View style={{ width: '100%', gap: spacing.sm, marginTop: spacing.xl }}>
              <Button
                title="Print token"
                icon="print-outline"
                onPress={() => setReceipt({ orderId: created.id, template: 'token', autoPrint: printer.data?.autoPrintToken ?? false })}
              />
              <Button title="View order" variant="outline" icon="open-outline" onPress={() => { setSuccessOpen(false); router.push((user?.role === 'waiter' ? '/tokens' : `/(app)/order/${created.id}`) as never); }} />
              <Button title="New bill" variant="ghost" onPress={() => setSuccessOpen(false)} />
            </View>
          </View>
        ) : null}
      </Sheet>

      {receipt ? (
        <ReceiptSheet
          orderId={receipt.orderId}
          template={receipt.template}
          visible={!!receipt}
          autoPrint={receipt.autoPrint}
          onClose={() => setReceipt(null)}
        />
      ) : null}
    </Screen>
  );
}
