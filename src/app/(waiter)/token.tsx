import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { ProductBrowser, type AddPayload } from '@/components/ProductBrowser';
import { ReceiptSheet } from '@/components/ReceiptSheet';
import { Badge, Button, Card, Divider, EmptyState, Header, Screen, Sheet, Txt } from '@/components/ui';
import {
  addServed,
  billToken,
  finishServed,
  serveTokenItems,
  tokenById,
  type FlowToken,
} from '@/data/kitchenFlow';
import { appendItems, getOrder, orderItems, orderPayments } from '@/data/orders';
import { getBusiness, getUpiSettings } from '@/data/settings';
import { buildUpiUri } from '@/lib/gst';
import { formatPaise } from '@/lib/money';
import { formatToken } from '@/lib/token';
import { useAuth } from '@/state/auth';
import { useSync } from '@/state/sync';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

function clock(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/**
 * One live token for the waiter.
 *
 * Serve hands over what the kitchen made, all of it or one portion at a time.
 * Add items sends the new quantity to the kitchen. When every item is served the
 * page shows Bill: it takes cash or UPI, prints the bill and closes the token,
 * so the token leaves Live and goes to History.
 */
export default function WaiterTokenScreen() {
  const { id, bill } = useLocalSearchParams<{ id: string; bill?: string }>();
  const { colors } = useTheme();
  const router = useRouter();
  const user = useAuth((state) => state.user);
  const sync = useSync((state) => state.sync);
  const queryClient = useQueryClient();

  const [snapshot, setSnapshot] = useState<FlowToken | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [billOpen, setBillOpen] = useState(bill === '1');
  const [receipt, setReceipt] = useState<{ orderId: string; autoPrint: boolean } | null>(null);
  const [added, setAdded] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  const [method, setMethod] = useState<'cash' | 'upi'>('cash');

  const token = useQuery({
    queryKey: ['token', id],
    queryFn: () => tokenById(id),
    enabled: !!id,
    refetchInterval: 1500,
  });
  const order = useQuery({ queryKey: ['order', id], queryFn: () => getOrder(id), enabled: !!id });
  const lines = useQuery({ queryKey: ['order-items', id], queryFn: () => orderItems(id), enabled: !!id });
  const payments = useQuery({ queryKey: ['order-payments', id], queryFn: () => orderPayments(id), enabled: !!id });
  const upi = useQuery({ queryKey: ['upi'], queryFn: getUpiSettings });
  const business = useQuery({ queryKey: ['business'], queryFn: getBusiness });

  useEffect(() => {
    if (token.data) setSnapshot(token.data);
  }, [token.data]);

  const data: FlowToken | null = token.data ?? snapshot;
  const total = order.data?.total_paise ?? data?.totalPaise ?? 0;
  const paid = order.data?.paid_paise ?? data?.paidPaise ?? 0;
  const due = Math.max(0, total - paid);

  const accounts = upi.data?.accounts ?? [];
  const selectedAccount = accounts.find((account: any) => account.id === upi.data?.selectedId) ?? accounts[0];
  const upiId = selectedAccount?.upiId ?? upi.data?.upiId ?? '';

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['token', id] });
    await queryClient.invalidateQueries({ queryKey: ['order', id] });
    await queryClient.invalidateQueries({ queryKey: ['order-items', id] });
    await queryClient.invalidateQueries({ queryKey: ['order-payments', id] });
    await queryClient.invalidateQueries({ queryKey: ['liveTokens'] });
    await queryClient.invalidateQueries({ queryKey: ['billTokens'] });
    await queryClient.invalidateQueries({ queryKey: ['serveTokens'] });
    await queryClient.invalidateQueries({ queryKey: ['kitchenBoard'] });
    await queryClient.invalidateQueries({ queryKey: ['kitchenDemand'] });
    await queryClient.invalidateQueries({ queryKey: ['history'] });
    void sync();
  };

  const run = async (key: string, work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(key);
    setError(null);
    try {
      await work();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update the token.');
    } finally {
      setBusy(null);
    }
  };

  const addItem = async (payload: AddPayload) => {
    if (!data || !user) return;
    await run('add', async () => {
      await appendItems(
        data.id,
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
      setAdded((count) => count + 1);
    });
  };

  const settle = async () => {
    if (!data || !user || busy) return;
    setBusy('bill');
    setError(null);
    try {
      await billToken(data.id, due > 0 ? { method, amountPaise: due } : null, user);
      await refresh();
      setClosed(true);
      setBillOpen(false);
      setReceipt({ orderId: data.id, autoPrint: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not close the bill.');
    } finally {
      setBusy(null);
    }
  };

  if (!data) {
    return (
      <Screen padded>
        <Header title="Token" onBack={() => router.back()} />
        <EmptyState
          icon="receipt-outline"
          title={token.isLoading ? 'Loading token…' : 'This token is closed'}
          message={token.isLoading ? undefined : 'It is in History now.'}
        />
      </Screen>
    );
  }

  const allServed = data.allServed;
  const serveQty = data.serveQty;

  return (
    <Screen padded scroll>
      <Header
        title={`Token ${formatToken(data.tokenNo)}`}
        subtitle={`${clock(data.createdAt)} · ${data.totalQty} items`}
        onBack={() => (closed ? router.replace('/(waiter)/tokens' as never) : router.back())}
        right={
          <Pressable
            onPress={() => setReceipt({ orderId: data.id, autoPrint: false })}
            accessibilityRole="button"
            accessibilityLabel="Print token"
            style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}
          >
            <Ionicons name="print-outline" size={18} color={colors.text} />
          </Pressable>
        }
      />

      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <Badge label={allServed ? 'Served' : serveQty > 0 ? 'Ready' : data.doneQty > 0 ? 'Making' : 'New'} tone={allServed ? 'success' : serveQty > 0 ? 'brand' : data.doneQty > 0 ? 'warning' : 'neutral'} />
        <Badge label={due > 0 ? `${formatPaise(due)} due` : 'Paid'} tone={due > 0 ? 'warning' : 'success'} />
      </View>

      <Card style={{ marginTop: spacing.md, gap: 2 }}>
        {data.items.map((item) => {
          const left = item.doneQty - item.servedQty;
          return (
            <View
              key={item.id}
              style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: colors.border }}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontFamily: font.semibold, fontSize: 14, color: item.servedQty >= item.qty ? colors.textSecondary : colors.text }} numberOfLines={1}>
                  {item.qty} × {item.name}
                </Text>
                <Text style={{ fontFamily: font.medium, fontSize: 11, color: item.servedQty >= item.qty ? colors.success : item.doneQty >= item.qty ? colors.brandDark : colors.textSecondary }} numberOfLines={1}>
                  {item.servedQty >= item.qty
                    ? 'All served'
                    : item.doneQty >= item.qty
                      ? `Ready · ${item.doneQty} made`
                      : `Making ${item.doneQty}/${item.qty}`}
                  {item.variant ? ` · ${item.variant}` : ''}
                  {item.notes ? ` · ${item.notes}` : ''}
                </Text>
              </View>
              {left > 0 ? (
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <SmallAction label="+1" disabled={busy === item.id} onPress={() => void run(item.id, () => addServed(item.id, user!))} />
                  <SmallAction label="All" disabled={busy === item.id} onPress={() => void run(item.id, () => finishServed(item.id, user!))} />
                </View>
              ) : (
                <Ionicons name="checkmark-circle" size={20} color={colors.success} />
              )}
            </View>
          );
        })}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.md }}>
          <Txt variant="bodyStrong">Total</Txt>
          <Txt variant="bodyStrong">{formatPaise(total)}</Txt>
        </View>
        {due > 0 ? (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 }}>
            <Txt variant="smallStrong" tone="warning">Due</Txt>
            <Txt variant="smallStrong" tone="warning">{formatPaise(due)}</Txt>
          </View>
        ) : null}
      </Card>

      {error ? (
        <Txt variant="small" tone="error" style={{ marginTop: spacing.sm }}>{error}</Txt>
      ) : null}

      <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg }}>
        {serveQty > 0 ? (
          <Button
            title={`Serve ${serveQty}`}
            icon="checkmark-done"
            style={{ flex: 1 }}
            loading={busy === 'serve'}
            disabled={!!busy}
            onPress={() => void run('serve', () => serveTokenItems(data.id, user!))}
          />
        ) : null}
        <Button
          title="Add items"
          icon="add"
          variant={allServed ? 'primary' : 'outline'}
          style={{ flex: 1 }}
          onPress={() => {
            setAdded(0);
            setAddOpen(true);
          }}
        />
        {allServed ? (
          <Button
            title="Bill"
            icon="cash-outline"
            style={{ flex: 1 }}
            onPress={() => {
              setMethod(upiId ? 'upi' : 'cash');
              setBillOpen(true);
            }}
          />
        ) : null}
      </View>

      {!allServed ? (
        <Txt variant="small" tone="muted" style={{ marginTop: spacing.sm }}>
          {serveQty > 0
            ? 'Serve the food that is ready. The guest can add more until the bill closes.'
            : 'The kitchen is making this token. It shows Serve when the food is ready.'}
        </Txt>
      ) : (
        <Txt variant="small" tone="success" style={{ marginTop: spacing.sm }}>
          Every item is served. Add items or take the bill.
        </Txt>
      )}

      <Sheet
        visible={billOpen}
        onClose={() => setBillOpen(false)}
        title={`Bill · token ${formatToken(data.tokenNo)}`}
        tall
        footer={
          <Button
            title={busy === 'bill' ? 'Closing…' : due > 0 ? `Take ${formatPaise(due)} · print bill` : 'Close · print bill'}
            icon="checkmark-done"
            size="lg"
            loading={busy === 'bill'}
            disabled={busy === 'bill'}
            onPress={() => void settle()}
          />
        }
      >
        <Card style={{ marginBottom: spacing.md }}>
          {(lines.data ?? []).map((line) => (
            <View key={line.id} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4, gap: spacing.sm }}>
              <Text style={{ fontFamily: font.medium, fontSize: 13, color: colors.text, flex: 1 }} numberOfLines={2}>
                {line.qty} × {line.name}
                {line.variant_name ? ` (${line.variant_name})` : ''}
              </Text>
              <Text style={{ fontFamily: font.semibold, fontSize: 13, color: colors.text }}>{formatPaise(line.line_total_paise)}</Text>
            </View>
          ))}
          <Divider style={{ marginVertical: spacing.sm }} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Txt variant="small" tone="muted">Subtotal</Txt>
            <Txt variant="small">{formatPaise(order.data?.subtotal_paise ?? 0)}</Txt>
          </View>
          {(order.data?.tax_paise ?? 0) > 0 ? (
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 }}>
              <Txt variant="small" tone="muted">GST</Txt>
              <Txt variant="small">{formatPaise(order.data?.tax_paise ?? 0)}</Txt>
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
            <Txt variant="bodyStrong">Total</Txt>
            <Txt variant="bodyStrong">{formatPaise(total)}</Txt>
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 }}>
            <Txt variant="small" tone="muted">Paid already</Txt>
            <Txt variant="small">{formatPaise(paid)}</Txt>
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 }}>
            <Txt variant="smallStrong" tone={due > 0 ? 'warning' : 'success'}>To collect</Txt>
            <Txt variant="smallStrong" tone={due > 0 ? 'warning' : 'success'}>{formatPaise(due)}</Txt>
          </View>
        </Card>

        {due > 0 ? (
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
        ) : (
          <Txt variant="small" tone="success" style={{ marginBottom: spacing.md }}>Payment is complete. Close and print the bill.</Txt>
        )}

        {due > 0 && method === 'upi' ? (
          upiId ? (
            <Card tone="brand" style={{ alignItems: 'center' }}>
              <Text style={{ fontFamily: font.semibold, fontSize: 11, letterSpacing: 1.2, color: '#5A4215' }}>SCAN TO PAY</Text>
              <View style={{ backgroundColor: '#FFFFFF', padding: spacing.sm, borderRadius: radius.md, marginVertical: spacing.sm }}>
                <QRCode
                  value={buildUpiUri({
                    upiId,
                    merchantName: selectedAccount?.merchantName || business.data?.name || 'FRYZ',
                    amountPaise: due,
                    reference: `T${data.tokenNo}`,
                  })}
                  size={160}
                  color="#202321"
                  backgroundColor="#FFFFFF"
                />
              </View>
              <Text style={{ fontFamily: font.bold, fontSize: 18, color: '#202321' }}>{formatPaise(due)}</Text>
              <Text style={{ fontFamily: font.bold, fontSize: 13, color: '#202321', marginTop: 4 }}>{upiId}</Text>
              <Text style={{ fontFamily: font.regular, fontSize: 11, color: '#5A4215', marginTop: 2 }}>Ref T{data.tokenNo}</Text>
            </Card>
          ) : (
            <Card tone="brand">
              <Text style={{ fontFamily: font.regular, fontSize: 12, color: '#5A4215' }}>
                No UPI ID is saved on this phone. Ask the owner to add it in Settings → Payments. You can still take the
                money on UPI and mark the bill paid.
              </Text>
            </Card>
          )
        ) : null}

        {(payments.data ?? []).length ? (
          <Txt variant="small" tone="muted" style={{ marginTop: spacing.sm }}>
            {(payments.data ?? []).map((payment) => `${payment.method.toUpperCase()} ${formatPaise(payment.amount_paise)}`).join(' · ')}
          </Txt>
        ) : null}

        {error ? <Txt variant="small" tone="error" style={{ marginTop: spacing.sm }}>{error}</Txt> : null}
      </Sheet>

      <Sheet
        visible={addOpen}
        onClose={() => setAddOpen(false)}
        title={`Add items · token ${formatToken(data.tokenNo)}`}
        tall
        footer={<Button title={added ? `Done · ${added} added` : 'Close'} onPress={() => setAddOpen(false)} />}
      >
        {added ? (
          <Txt variant="small" tone="success" style={{ marginBottom: spacing.sm }}>
            {added} {added === 1 ? 'item' : 'items'} added. The kitchen sees the new quantity.
          </Txt>
        ) : (
          <Txt variant="small" tone="muted" style={{ marginBottom: spacing.sm }}>Tap an item to add it to this token.</Txt>
        )}
        <ProductBrowser columns={2} onAdd={(payload) => void addItem(payload)} />
      </Sheet>

      {receipt ? (
        <ReceiptSheet
          orderId={receipt.orderId}
          template="bill"
          visible={!!receipt}
          autoPrint={receipt.autoPrint}
          onClose={() => {
            setReceipt(null);
            if (closed) router.replace('/(waiter)/tokens' as never);
          }}
        />
      ) : null}
    </Screen>
  );
}

function SmallAction({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label === '+1' ? 'Serve one more' : 'Serve all made'}
      style={({ pressed }) => ({
        minWidth: 44,
        height: 32,
        paddingHorizontal: 8,
        borderRadius: radius.sm,
        backgroundColor: colors.bgSecondary,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.5 : pressed ? 0.75 : 1,
      })}
    >
      <Text style={{ fontFamily: font.semibold, fontSize: 12, color: colors.text }}>{label}</Text>
    </Pressable>
  );
}
