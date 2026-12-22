import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Badge, Button, Card, Chip, Field, Header, IconButton, Screen, SectionTitle, Sheet, Txt } from '@/components/ui';
import { createPurchase, listIngredients, listPurchases, listSuppliers, purchaseLines } from '@/data/inventory';
import { istDate, prettyDateShort } from '@/lib/dates';
import { formatMilli, formatPaise, rupeesToPaise } from '@/lib/money';
import { useAuth } from '@/state/auth';
import { PERMISSIONS } from '@/lib/permissions';
import { useTheme } from '@/theme/ThemeContext';
import { font, spacing } from '@/theme/tokens';

type Line = { ingredientId: string; name: string; unit: string; qty: string; cost: string };

export default function PurchasesScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const user = useAuth((state) => state.user);
  const can = useAuth((state) => state.can);
  const [open, setOpen] = useState(false);
  const [supplierId, setSupplierId] = useState<string | null>(null);
  const [date, setDate] = useState(istDate());
  const [invoiceNo, setInvoiceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [paidNow, setPaidNow] = useState(true);
  const [method, setMethod] = useState('cash');
  const [lines, setLines] = useState<Line[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickedLine, setPickedLine] = useState<{ ingredientId: string; name: string; unit: string } | null>(null);
  const [qty, setQty] = useState('');
  const [cost, setCost] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);

  const purchases = useQuery({ queryKey: ['purchases'], queryFn: () => listPurchases(100) });
  const suppliers = useQuery({ queryKey: ['suppliers'], queryFn: listSuppliers });
  const ingredients = useQuery({ queryKey: ['ingredients'], queryFn: listIngredients });
  const detail = useQuery({ queryKey: ['purchaseLines', expanded], queryFn: () => purchaseLines(expanded!), enabled: !!expanded });

  const total = lines.reduce((sum, line) => sum + Math.round((parseFloat(line.qty || '0') * 1000 / 1000) * rupeesToPaise(line.cost)), 0);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['purchases'] });
    await queryClient.invalidateQueries({ queryKey: ['ingredients'] });
    await queryClient.invalidateQueries({ queryKey: ['lowStock'] });
    await queryClient.invalidateQueries({ queryKey: ['stockValuation'] });
    await queryClient.invalidateQueries({ queryKey: ['summary'] });
  };

  const save = async () => {
    if (!user || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (!lines.length) throw new Error('Add at least one ingredient line.');
      await createPurchase({
        supplierId,
        supplierName: suppliers.data?.find((row) => row.id === supplierId)?.name ?? null,
        invoiceNo: invoiceNo.trim() || null,
        purchaseDate: date,
        lines: lines.map((line) => ({
          ingredientId: line.ingredientId,
          qtyMilli: Math.round(parseFloat(line.qty || '0') * 1000),
          unitCostPaise: rupeesToPaise(line.cost),
        })),
        paidPaise: paidNow ? total : 0,
        paymentMethod: method,
        notes: notes.trim() || null,
        actor: user,
      });
      setLines([]);
      setInvoiceNo('');
      setNotes('');
      setOpen(false);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save purchase.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen padded scroll>
      <Header
        title="Purchases"
        subtitle="Stock bought from suppliers"
        onBack={() => router.back()}
        right={can(PERMISSIONS.PURCHASES_CREATE) ? <IconButton icon="add" label="Record purchase" tone="brand" onPress={() => { setSupplierId(null); setDate(istDate()); setInvoiceNo(''); setNotes(''); setPaidNow(true); setMethod('cash'); setLines([]); setError(null); setOpen(true); }} /> : null}
      />

      <SectionTitle title="Purchase history" action={<Txt variant="small" tone="muted">Latest 100</Txt>} />
      <View style={{ gap: spacing.sm }}>
        {(purchases.data ?? []).map((purchase) => (
          <Card key={purchase.id} onPress={() => setExpanded(expanded === purchase.id ? null : purchase.id)}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ flex: 1 }}>
                <Txt variant="bodyStrong">{purchase.supplier_name ?? 'Local purchase'}</Txt>
                <Txt variant="small" tone="muted">
                  {prettyDateShort(purchase.purchase_date)} · {purchase.invoice_no ?? 'No invoice'} · {purchase.payment_method}
                </Txt>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Txt variant="bodyStrong">{formatPaise(purchase.total_paise)}</Txt>
                <Badge label={purchase.status} tone={purchase.status === 'paid' ? 'success' : 'warning'} size="sm" />
              </View>
            </View>
            {expanded === purchase.id ? (
              <View style={{ marginTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: spacing.sm }}>
                {(detail.data ?? []).map((line) => (
                  <View key={line.id} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 }}>
                    <Txt variant="small">
                      {line.ingredient_name} · {formatMilli(line.qty_milli)} {line.unit}
                    </Txt>
                    <Txt variant="small" tone="muted">{formatPaise(line.total_paise)}</Txt>
                  </View>
                ))}
              </View>
            ) : null}
          </Card>
        ))}
        {!purchases.data?.length ? (
          <Card style={{ alignItems: 'center', paddingVertical: spacing.xl }}>
            <Ionicons name="bag-handle-outline" size={30} color={colors.textSecondary} />
            <Txt variant="bodyStrong" style={{ marginTop: spacing.sm }}>No purchases recorded</Txt>
            <Txt variant="small" tone="muted" align="center" style={{ marginTop: 2, marginBottom: spacing.md }}>Record stock purchases to update ingredient levels and costs.</Txt>
            {can(PERMISSIONS.PURCHASES_CREATE) ? <Button title="Record purchase" icon="add" full={false} onPress={() => { setSupplierId(null); setDate(istDate()); setInvoiceNo(''); setNotes(''); setPaidNow(true); setMethod('cash'); setLines([]); setError(null); setOpen(true); }} /> : null}
          </Card>
        ) : null}
      </View>

      <Sheet visible={open && can(PERMISSIONS.PURCHASES_CREATE)} onClose={() => setOpen(false)} title="New purchase" tall footer={<Button title={`Save purchase · ${formatPaise(total)}`} onPress={() => void save()} loading={busy} />}>
        <Txt variant="smallStrong" style={{ marginBottom: spacing.sm }}>Supplier</Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md }}>
          {(suppliers.data ?? []).map((supplier) => (
            <Chip key={supplier.id} label={supplier.name} active={supplierId === supplier.id} onPress={() => setSupplierId(supplier.id)} />
          ))}
          {!suppliers.data?.length ? (
            <Pressable onPress={() => router.push('/suppliers')} accessibilityRole="button">
              <Txt variant="smallStrong" tone="brand">Add a supplier first</Txt>
            </Pressable>
          ) : null}
        </View>
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <Field label="Date" value={date} onChangeText={setDate} containerStyle={{ flex: 1 }} />
          <Field label="Invoice no." value={invoiceNo} onChangeText={setInvoiceNo} containerStyle={{ flex: 1 }} placeholder="Optional" />
        </View>

        <Txt variant="smallStrong" style={{ marginBottom: spacing.sm }}>Items</Txt>
        {lines.map((line, index) => (
          <Card key={`${line.ingredientId}-${index}`} style={{ marginBottom: spacing.sm }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <Txt variant="smallStrong">{line.name}</Txt>
              <Pressable onPress={() => setLines(lines.filter((_, i) => i !== index))} accessibilityRole="button" hitSlop={6}>
                <Ionicons name="trash-outline" size={16} color={colors.error} />
              </Pressable>
            </View>
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <Field containerStyle={{ flex: 1 }} value={line.qty} keyboardType="decimal-pad" label={`Qty (${line.unit})`} onChangeText={(value) => { const next = [...lines]; next[index] = { ...line, qty: value }; setLines(next); }} />
              <Field containerStyle={{ flex: 1 }} value={line.cost} keyboardType="decimal-pad" label={`Cost / ${line.unit} (₹)`} onChangeText={(value) => { const next = [...lines]; next[index] = { ...line, cost: value }; setLines(next); }} />
            </View>
          </Card>
        ))}
        <Button title="Add ingredient line" variant="outline" icon="add" onPress={() => setPickerOpen(true)} />

        <View style={{ height: spacing.md }} />
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md }}>
          <Txt variant="bodyStrong">Total</Txt>
          <Txt variant="h2">{formatPaise(total)}</Txt>
        </View>
        <Txt variant="smallStrong" style={{ marginBottom: spacing.sm }}>Payment</Txt>
        <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md }}>
          <Chip label="Paid" active={paidNow} onPress={() => setPaidNow(true)} />
          <Chip label="Unpaid" active={!paidNow} onPress={() => setPaidNow(false)} />
          {['cash', 'upi', 'card'].map((option) => (
            <Chip key={option} label={option.toUpperCase()} active={method === option} onPress={() => setMethod(option)} />
          ))}
        </View>
        <Field label="Notes" value={notes} onChangeText={setNotes} placeholder="Optional" />
        {error ? <Txt variant="small" tone="error">{error}</Txt> : null}
      </Sheet>

      <Sheet visible={pickerOpen} onClose={() => setPickerOpen(false)} title="Pick ingredient">
        {(ingredients.data ?? []).map((ingredient) => (
          <Pressable
            key={ingredient.id}
            onPress={() => {
              setPickedLine({ ingredientId: ingredient.id, name: ingredient.name, unit: ingredient.unit });
              setQty('');
              setCost(String(ingredient.unit_cost_paise / 100));
              setPickerOpen(false);
            }}
            style={{ paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border, flexDirection: 'row', justifyContent: 'space-between' }}
          >
            <Txt variant="bodyStrong">{ingredient.name}</Txt>
            <Txt variant="small" tone="muted">
              {formatMilli(ingredient.stock_milli)} {ingredient.unit} in stock
            </Txt>
          </Pressable>
        ))}
      </Sheet>

      <Sheet visible={!!pickedLine} onClose={() => setPickedLine(null)} title={pickedLine?.name} footer={<Button title="Add line" onPress={() => { if (!pickedLine || !qty) return; setLines([...lines, { ...pickedLine, qty, cost }]); setPickedLine(null); }} disabled={!qty} />}>
        <Field label={`Quantity (${pickedLine?.unit ?? 'unit'})`} value={qty} onChangeText={setQty} keyboardType="decimal-pad" autoFocus placeholder="0" />
        <Field label="Cost per unit (₹)" value={cost} onChangeText={setCost} keyboardType="decimal-pad" />
      </Sheet>
    </Screen>
  );
}
