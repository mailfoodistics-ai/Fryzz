import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Badge, Button, Card, Header, Screen, SectionTitle, Txt } from '@/components/ui';
import { listMenuItems } from '@/data/menu';
import { listIngredients } from '@/data/inventory';
import { formatPaise } from '@/lib/money';
import { useTheme } from '@/theme/ThemeContext';
import { font, spacing } from '@/theme/tokens';

export default function RecipesScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const [onlyMissing, setOnlyMissing] = useState(false);
  const items = useQuery({ queryKey: ['menu', null, '', 'all'], queryFn: () => listMenuItems() });
  const ingredients = useQuery({ queryKey: ['ingredients'], queryFn: listIngredients });

  const data = (items.data ?? []).filter((item) => (onlyMissing ? !item.has_recipe : true));

  return (
    <Screen padded scroll>
      <Header title="Recipes" onBack={() => router.back()} />

      <Pressable onPress={() => setOnlyMissing(!onlyMissing)} accessibilityRole="button" style={{ marginTop: spacing.lg, alignSelf: 'flex-start' }}>
        <Badge label={onlyMissing ? 'Showing items without a recipe' : 'Show items without a recipe'} tone={onlyMissing ? 'brand' : 'neutral'} />
      </Pressable>

      <SectionTitle title="Menu items" action={<Txt variant="small" tone="muted">{data.length} items</Txt>} />
      <View style={{ gap: spacing.sm }}>
        {data.map((item) => {
          const servings = item.available_servings;
          return (
            <Card key={item.id} onPress={() => router.push(`/(app)/recipe/${item.id}`)}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                <View style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: item.has_recipe ? `${colors.success}18` : colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}>
                  <Ionicons name={item.has_recipe ? 'flask' : 'flask-outline'} size={18} color={item.has_recipe ? colors.success : colors.textSecondary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Txt variant="bodyStrong">{item.name}</Txt>
                  <Txt variant="small" tone="muted">
                    {item.has_recipe ? `Can make ${servings ?? 0} servings with current stock` : 'No recipe linked — stock will not deduct'}
                  </Txt>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Txt variant="smallStrong">{formatPaise(item.price_paise)}</Txt>
                  <Txt variant="small" tone={item.has_recipe ? 'success' : 'warning'}>
                    {item.has_recipe ? 'Linked' : 'Add'}
                  </Txt>
                </View>
              </View>
            </Card>
          );
        })}
        {!data.length ? (
          <Txt variant="small" tone="muted">
            {ingredients.data?.length ? 'Every item has a recipe.' : 'Add ingredients in Inventory first, then link them here.'}
          </Txt>
        ) : null}
      </View>
    </Screen>
  );
}
