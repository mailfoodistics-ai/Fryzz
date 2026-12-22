import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Badge, Button, Card, Field, Header, Screen, SectionTitle, Sheet, Txt } from '@/components/ui';
import { getMenuItem } from '@/data/menu';
import { getRecipe, listIngredients, saveRecipe } from '@/data/inventory';
import { formatMilli, formatPaise } from '@/lib/money';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

type Line = { ingredientId: string; qtyMilli: number; name: string; unit: string; cost: number };

export default function RecipeEditor() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [lines, setLines] = useState<Line[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [qty, setQty] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const item = useQuery({ queryKey: ['menuItem', id], queryFn: () => getMenuItem(id), enabled: !!id });
  const recipe = useQuery({ queryKey: ['recipe', id], queryFn: () => getRecipe(id), enabled: !!id });
  const ingredients = useQuery({ queryKey: ['ingredients'], queryFn: listIngredients });

  useEffect(() => {
    if (!recipe.data) return;
    setLines(
      recipe.data.lines.map((line) => ({
        ingredientId: line.ingredient_id,
        qtyMilli: line.qty_milli,
        name: line.name ?? 'Ingredient',
        unit: line.unit ?? 'g',
        cost: line.unit_cost_paise ?? 0,
      })),
    );
  }, [recipe.data]);

  const costPaise = lines.reduce((sum, line) => sum + Math.round((line.qtyMilli / 1000) * line.cost), 0);

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await saveRecipe(id, lines.map((line) => ({ ingredientId: line.ingredientId, qtyMilli: line.qtyMilli })));
      await queryClient.invalidateQueries({ queryKey: ['menu'] });
      await queryClient.invalidateQueries({ queryKey: ['recipe', id] });
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save recipe.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen padded scroll>
      <Header title={item.data?.name ?? 'Recipe'} subtitle="Ingredients used per serving" onBack={() => router.back()} />

      <Card style={{ marginTop: spacing.lg, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View>
          <Txt variant="small" tone="muted">Recipe cost per serving</Txt>
          <Txt variant="h2">{formatPaise(costPaise)}</Txt>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Txt variant="small" tone="muted">Selling price</Txt>
          <Txt variant="h2">{formatPaise(item.data?.price_paise ?? 0)}</Txt>
          {(item.data?.price_paise ?? 0) > 0 ? (
            <Badge
              label={`${Math.max(0, Math.round(((item.data!.price_paise - costPaise) / item.data!.price_paise) * 100))}% margin`}
              tone="success"
              size="sm"
            />
          ) : null}
        </View>
      </Card>

      <SectionTitle title="Ingredients" action={<Pressable onPress={() => { setChosen(null); setQty(''); setPickerOpen(true); }} hitSlop={8}><Txt variant="smallStrong" tone="brand">+ Add</Txt></Pressable>} />
      <View style={{ gap: spacing.sm }}>
        {lines.map((line, index) => (
          <Card key={line.ingredientId}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
              <View style={{ flex: 1 }}>
                <Txt variant="bodyStrong">{line.name}</Txt>
                <Txt variant="small" tone="muted">
                  {formatMilli(line.qtyMilli)} {line.unit} · {formatPaise(Math.round((line.qtyMilli / 1000) * line.cost))}
                </Txt>
              </View>
              <Field
                containerStyle={{ width: 96, marginBottom: 0 }}
                value={String(line.qtyMilli / 1000)}
                keyboardType="decimal-pad"
                onChangeText={(value) => {
                  const next = [...lines];
                  next[index] = { ...line, qtyMilli: Math.max(0, Math.round(parseFloat(value || '0') * 1000)) };
                  setLines(next);
                }}
              />
              <Pressable onPress={() => setLines(lines.filter((_, i) => i !== index))} accessibilityRole="button" accessibilityLabel={`Remove ${line.name}`} hitSlop={6}>
                <Ionicons name="trash-outline" size={18} color={colors.error} />
              </Pressable>
            </View>
          </Card>
        ))}
        {!lines.length ? <Txt variant="small" tone="muted">No ingredients yet. Add what one serving uses.</Txt> : null}
      </View>

      <View style={{ gap: spacing.sm, marginTop: spacing.xl }}>
        <Button title="Save recipe" onPress={() => void save()} loading={busy} />
        {error ? <Txt variant="small" tone="error">{error}</Txt> : null}
      </View>

      <Sheet visible={pickerOpen} onClose={() => setPickerOpen(false)} title="Add ingredient">
        {(ingredients.data ?? []).map((ingredient) => (
          <Pressable
            key={ingredient.id}
            onPress={() => setChosen(ingredient.id)}
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              paddingVertical: spacing.sm,
              borderBottomWidth: 1,
              borderBottomColor: colors.border,
            }}
          >
            <View>
              <Txt variant="bodyStrong">{ingredient.name}</Txt>
              <Txt variant="small" tone="muted">
                {formatMilli(ingredient.stock_milli)} {ingredient.unit} in stock
              </Txt>
            </View>
            {chosen === ingredient.id ? <Ionicons name="checkmark-circle" size={20} color={colors.brandDark} /> : null}
          </Pressable>
        ))}
        <View style={{ height: spacing.md }} />
        <Field label="Quantity per serving" value={qty} onChangeText={setQty} keyboardType="decimal-pad" placeholder="0" hint="Use the ingredient unit (g, ml, piece)." />
        <Button
          title="Add to recipe"
          disabled={!chosen || !qty}
          onPress={() => {
            const ingredient = ingredients.data?.find((row) => row.id === chosen);
            if (!ingredient) return;
            setLines((current) => [
              ...current.filter((line) => line.ingredientId !== ingredient.id),
              {
                ingredientId: ingredient.id,
                qtyMilli: Math.round(parseFloat(qty) * 1000),
                name: ingredient.name,
                unit: ingredient.unit,
                cost: ingredient.unit_cost_paise,
              },
            ]);
            setPickerOpen(false);
            setQty('');
            setChosen(null);
          }}
        />
      </Sheet>
    </Screen>
  );
}
