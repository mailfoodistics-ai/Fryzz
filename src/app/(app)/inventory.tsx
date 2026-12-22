import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Badge, Button, Card, Chip, Field, Header, IconButton, ProgressBar, Screen, SectionTitle, Segmented, Sheet, Txt } from '@/components/ui';
import {
  adjustStock,
  ingredientConsumption,
  listIngredients,
  listMovements,
  lowStockIngredients,
  listSuppliers,
  saveIngredient,
  stockValuation,
  UNITS,
  type Ingredient,
} from '@/data/inventory';
import { addDays, istDate, prettyTime } from '@/lib/dates';
import { formatMilli, formatPaise, formatPaiseShort, rupeesToPaise } from '@/lib/money';
import { PERMISSIONS } from '@/lib/permissions';
import { useAuth } from '@/state/auth';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

export default function InventoryScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const user = useAuth((state) => state.user);
  const can = useAuth((state) => state.can);
  const [tab, setTab] = useState<'stock' | 'movements'>('stock');
  const [selected, setSelected] = useState<Ingredient | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [editingIngredient, setEditingIngredient] = useState<Ingredient | null>(null);
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('g');
  const [sku, setSku] = useState('');
  const [supplierId, setSupplierId] = useState<string | null>(null);
  const [minStock, setMinStock] = useState('');
  const [cost, setCost] = useState('');
  const [opening, setOpening] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adjustType, setAdjustType] = useState<'adjustment' | 'wastage' | 'damage'>('adjustment');
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustNote, setAdjustNote] = useState('');

  const ingredients = useQuery({ queryKey: ['ingredients'], queryFn: listIngredients });
  const suppliers = useQuery({ queryKey: ['suppliers'], queryFn: listSuppliers });
  const low = useQuery({ queryKey: ['lowStock'], queryFn: lowStockIngredients });
  const valuation = useQuery({ queryKey: ['stockValuation'], queryFn: stockValuation });
  const movements = useQuery({ queryKey: ['movements'], queryFn: () => listMovements({ limit: 80 }) });
  const consumption = useQuery({ queryKey: ['consumption'], queryFn: () => ingredientConsumption(addDays(istDate(), -6), istDate()) });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['ingredients'] });
    await queryClient.invalidateQueries({ queryKey: ['lowStock'] });
    await queryClient.invalidateQueries({ queryKey: ['stockValuation'] });
    await queryClient.invalidateQueries({ queryKey: ['movements'] });
    await queryClient.invalidateQueries({ queryKey: ['consumption'] });
    await queryClient.invalidateQueries({ queryKey: ['menu'] });
  };

  const stockValue = valuation.data ?? 0;
  const consumptionValue = useMemo(() => (consumption.data ?? []).reduce((sum, row) => sum + row.value_paise, 0), [consumption.data]);

  const openIngredientForm = (ingredient?: Ingredient) => {
    setEditingIngredient(ingredient ?? null);
    setName(ingredient?.name ?? '');
    setUnit(ingredient?.unit ?? 'g');
    setSku(ingredient?.sku ?? '');
    setSupplierId(ingredient?.supplier_id ?? null);
    setMinStock(ingredient ? String(ingredient.min_stock_milli / 1000) : '');
    setCost(ingredient ? String(ingredient.unit_cost_paise / 100) : '');
    setOpening('');
    setError(null);
    setAddOpen(true);
  };

  const save = async () => {
    if (!user || busy) return;
    setBusy(true);
    setError(null);
    try {
      await saveIngredient({
        id: editingIngredient?.id,
        name: name.trim(),
        unit,
        sku: sku.trim() || null,
        supplierId,
        minStockMilli: Math.round(parseFloat(minStock || '0') * 1000),
        unitCostPaise: rupeesToPaise(cost),
        openingStockMilli: Math.round(parseFloat(opening || '0') * 1000),
        actor: user,
      });
      setName('');
      setSku('');
      setSupplierId(null);
      setMinStock('');
      setCost('');
      setOpening('');
      setAddOpen(false);
      setEditingIngredient(null);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save ingredient.');
    } finally {
      setBusy(false);
    }
  };

  const submitAdjust = async (direction: 1 | -1) => {
    if (!selected || !user || busy) return;
    setBusy(true);
    setError(null);
    try {
      const qty = Math.round(parseFloat(adjustQty || '0') * 1000) * direction;
      if (!qty) throw new Error('Enter a quantity.');
      await adjustStock({ ingredientId: selected.id, deltaMilli: qty, type: adjustType, note: adjustNote || undefined, actor: user });
      setAdjustQty('');
      setAdjustNote('');
      setSelected(null);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not adjust stock.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen padded scroll>
      <Header
        title="Inventory"
        subtitle="Ingredients, wastage and stock value"
        onBack={() => router.back()}
        right={can(PERMISSIONS.INVENTORY_ADJUST) ? <IconButton icon="add" label="Add ingredient" tone="brand" onPress={() => openIngredientForm()} /> : null}
      />

      <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg }}>
        <Card style={{ flex: 1 }} padded>
          <Txt variant="meta" tone="muted">STOCK VALUE</Txt>
          <Txt variant="h2">{formatPaiseShort(stockValue)}</Txt>
          <Txt variant="small" tone="muted">{ingredients.data?.length ?? 0} ingredients</Txt>
        </Card>
        <Card style={{ flex: 1 }} padded>
          <Txt variant="meta" tone="muted">USED (7 DAYS)</Txt>
          <Txt variant="h2">{formatPaiseShort(consumptionValue)}</Txt>
          <Txt variant="small" tone="warning">{low.data?.length ?? 0} low stock</Txt>
        </Card>
      </View>

      <View style={{ marginTop: spacing.lg }}>
        <Segmented options={[{ label: 'Stock', value: 'stock' }, { label: 'Movements', value: 'movements' }]} value={tab} onChange={setTab} />
      </View>

      {tab === 'stock' ? (
        <>
          {(low.data ?? []).length ? (
            <>
              <SectionTitle title="Running low" />
              <Card>
                {(low.data ?? []).map((item) => (
                  <Pressable key={item.id} onPress={() => { setSelected(item); setAdjustType('adjustment'); }} style={{ paddingVertical: spacing.sm }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                      <Txt variant="smallStrong">{item.name}</Txt>
                      <Txt variant="small" tone="warning">
                        {formatMilli(item.stock_milli)} / {formatMilli(item.min_stock_milli)} {item.unit}
                      </Txt>
                    </View>
                    <ProgressBar value={item.min_stock_milli > 0 ? (item.stock_milli / item.min_stock_milli) * 100 : 0} tone="error" />
                  </Pressable>
                ))}
              </Card>
            </>
          ) : null}

          <SectionTitle title="All ingredients" action={<Pressable onPress={() => router.push('/purchases')} hitSlop={8}><Txt variant="smallStrong" tone="brand">Record purchase</Txt></Pressable>} />
          <View style={{ gap: spacing.sm }}>
            {(ingredients.data ?? []).map((item) => {
              const ratio = item.min_stock_milli > 0 ? (item.stock_milli / item.min_stock_milli) * 100 : 100;
              const value = Math.round((item.stock_milli / 1000) * item.unit_cost_paise);
              return (
                <Card key={item.id} onPress={() => { setSelected(item); setAdjustType('adjustment'); }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <View style={{ flex: 1 }}>
                      <Txt variant="bodyStrong">{item.name}</Txt>
                      <Txt variant="small" tone="muted">
                        {formatMilli(item.stock_milli)} {item.unit} · {formatPaise(item.unit_cost_paise)}/{item.unit}
                      </Txt>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Txt variant="bodyStrong">{formatPaise(value)}</Txt>
                      <Badge label={ratio <= 100 ? 'Low' : 'OK'} tone={ratio <= 100 ? 'error' : 'success'} size="sm" />
                    </View>
                  </View>
                  <View style={{ marginTop: spacing.sm }}>
                    <ProgressBar value={ratio} tone={ratio <= 100 ? 'error' : 'success'} />
                  </View>
                </Card>
              );
            })}
            {!ingredients.data?.length ? <Txt variant="small" tone="muted">No ingredients yet. Add potatoes, oil and packaging to track stock.</Txt> : null}
          </View>
        </>
      ) : (
        <>
          <SectionTitle title="Stock ledger" action={<Txt variant="small" tone="muted">Latest 80</Txt>} />
          <Card padded={false}>
            <View style={{ paddingHorizontal: spacing.lg }}>
              {(movements.data ?? []).map((movement) => (
                <View key={movement.id} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                  <View style={{ flex: 1 }}>
                    <Txt variant="smallStrong">{movement.ingredient_name}</Txt>
                    <Txt variant="small" tone="muted" numberOfLines={1}>
                      {movement.type} · {prettyTime(movement.created_at)}
                      {movement.note ? ` · ${movement.note}` : ''}
                    </Txt>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Txt variant="smallStrong" tone={movement.qty_milli < 0 ? 'error' : 'success'}>
                      {movement.qty_milli > 0 ? '+' : ''}
                      {formatMilli(movement.qty_milli)} {movement.unit}
                    </Txt>
                    <Txt variant="small" tone="muted">{formatPaise(movement.value_paise)}</Txt>
                  </View>
                </View>
              ))}
              {!movements.data?.length ? <Txt variant="small" tone="muted" style={{ paddingVertical: spacing.md }}>No stock movements yet.</Txt> : null}
            </View>
          </Card>
        </>
      )}

      <Sheet visible={!!selected} onClose={() => setSelected(null)} title={selected?.name}>
        {selected ? (
          <>
            {can(PERMISSIONS.INVENTORY_ADJUST) ? (
              <Button title="Edit ingredient details" icon="create-outline" variant="outline" size="sm" style={{ marginBottom: spacing.md }} onPress={() => { const item = selected; setSelected(null); if (item) openIngredientForm(item); }} />
            ) : null}
            <Card style={{ marginBottom: spacing.md }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Txt variant="small" tone="muted">In stock</Txt>
                <Txt variant="bodyStrong">
                  {formatMilli(selected.stock_milli)} {selected.unit}
                </Txt>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
                <Txt variant="small" tone="muted">Unit cost</Txt>
                <Txt variant="smallStrong">{formatPaise(selected.unit_cost_paise)}</Txt>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
                <Txt variant="small" tone="muted">Minimum level</Txt>
                <Txt variant="smallStrong">{formatMilli(selected.min_stock_milli)} {selected.unit}</Txt>
              </View>
            </Card>
            {can(PERMISSIONS.INVENTORY_ADJUST) || can(PERMISSIONS.WASTAGE_RECORD) ? (
              <>
                <Txt variant="smallStrong" style={{ marginBottom: spacing.sm }}>Adjust stock</Txt>
                <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm }}>
                  <Chip label="Adjustment" active={adjustType === 'adjustment'} onPress={() => setAdjustType('adjustment')} />
                  <Chip label="Wastage" active={adjustType === 'wastage'} onPress={() => setAdjustType('wastage')} />
                  <Chip label="Damage" active={adjustType === 'damage'} onPress={() => setAdjustType('damage')} />
                </View>
                <Field label={`Quantity (${selected.unit})`} value={adjustQty} onChangeText={setAdjustQty} keyboardType="decimal-pad" placeholder="0" />
                <Field label="Note" value={adjustNote} onChangeText={setAdjustNote} placeholder="Spoiled, recount, manual use…" />
                <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                  <Button title="Add stock" variant="outline" style={{ flex: 1 }} onPress={() => void submitAdjust(1)} disabled={busy} />
                  <Button title="Remove stock" variant="danger" style={{ flex: 1 }} onPress={() => void submitAdjust(-1)} disabled={busy} />
                </View>
                {error ? <Txt variant="small" tone="error" style={{ marginTop: spacing.sm }}>{error}</Txt> : null}
              </>
            ) : (
              <Txt variant="small" tone="muted">Your role can view stock but not change it.</Txt>
            )}
          </>
        ) : null}
      </Sheet>

      <Sheet visible={addOpen} onClose={() => setAddOpen(false)} title={editingIngredient ? 'Edit ingredient' : 'New ingredient'} footer={<Button title={editingIngredient ? 'Save changes' : 'Save ingredient'} onPress={() => void save()} loading={busy} />}>
        <Field label="Name" value={name} onChangeText={setName} placeholder="Potatoes" autoFocus />
        <Field label="SKU (optional)" value={sku} onChangeText={setSku} autoCapitalize="characters" placeholder="ING-001" />
        <Txt variant="smallStrong" style={{ marginBottom: spacing.sm }}>Unit</Txt>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm, marginBottom: spacing.md }}>
          {UNITS.map((option) => (
            <Chip key={option} label={option} active={unit === option} onPress={() => setUnit(option)} />
          ))}
        </ScrollView>
        {!editingIngredient ? <Field label={`Opening stock (${unit})`} value={opening} onChangeText={setOpening} keyboardType="decimal-pad" placeholder="0" /> : null}
        <Field label={`Minimum stock (${unit})`} value={minStock} onChangeText={setMinStock} keyboardType="decimal-pad" placeholder="0" />
        <Field label={`Cost per ${unit} (₹)`} value={cost} onChangeText={setCost} keyboardType="decimal-pad" placeholder="0.00" />
        <Txt variant="smallStrong" style={{ marginBottom: spacing.sm }}>Supplier</Txt>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm, marginBottom: spacing.md }}>
          <Chip label="None" active={!supplierId} onPress={() => setSupplierId(null)} />
          {(suppliers.data ?? []).map((supplier) => <Chip key={supplier.id} label={supplier.name} active={supplierId === supplier.id} onPress={() => setSupplierId(supplier.id)} />)}
        </ScrollView>
        {error ? <Txt variant="small" tone="error" style={{ marginTop: spacing.sm }}>{error}</Txt> : null}
      </Sheet>
    </Screen>
  );
}
