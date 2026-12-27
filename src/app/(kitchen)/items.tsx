import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Card, EmptyState, Header, Screen, Txt } from '@/components/ui';
import { kitchenItemDemand, setItemDone } from '@/data/kitchenFlow';
import { formatToken } from '@/lib/token';
import { useAuth } from '@/state/auth';
import { useSync } from '@/state/sync';
import { useTheme } from '@/theme/ThemeContext';
import { font, spacing } from '@/theme/tokens';

/** Work grouped by item: Fries 12, Burger 5, so the cook can batch them. */
export default function KitchenItemsScreen() {
  const { colors } = useTheme();
  const user = useAuth((state) => state.user);
  const sync = useSync((state) => state.sync);
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const demand = useQuery({ queryKey: ['kitchenItemDemand'], queryFn: kitchenItemDemand, refetchInterval: 4000 });

  const marDone = async (itemId: string) => {
    if (!user || busy) return;
    setBusy(itemId);
    setError(null);
    try {
      await setItemDone(itemId, true, user);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
      await queryClient.invalidateQueries({ queryKey: ['kitchenItemDemand'] });
      await queryClient.invalidateQueries({ queryKey: ['kitchenOrderBoard'] });
      await queryClient.invalidateQueries({ queryKey: ['liveTokens'] });
      await queryClient.invalidateQueries({ queryKey: ['readyTokens'] });
      void sync();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not mark the item.');
    } finally {
      setBusy(null);
    }
  };

  const total = (demand.data ?? []).reduce((sum, row) => sum + row.qty, 0);

  return (
    <Screen padded scroll>
      <Header title="Item list" subtitle={total ? `${total} items to make` : 'Nothing to make'} />

      {error ? (
        <Txt variant="small" tone="error" style={{ marginBottom: spacing.sm }}>{error}</Txt>
      ) : null}

      {(demand.data ?? []).length === 0 ? (
        <EmptyState icon="list-outline" title="No items" message="New orders appear here by themselves." />
      ) : null}

      <View style={{ gap: spacing.md }}>
        {(demand.data ?? []).map((item) => (
          <Card key={item.name}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={{ fontFamily: font.bold, fontSize: 17, color: colors.text }}>{item.name}</Text>
              <View style={{ minWidth: 42, height: 30, borderRadius: 9, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }}>
                <Text style={{ fontFamily: font.bold, fontSize: 16, color: '#202321' }}>{item.qty}</Text>
              </View>
            </View>
            <View style={{ marginTop: spacing.sm, gap: 2 }}>
              {item.rows.map((row) => (
                <View key={row.itemId} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 4 }}>
                  <Text style={{ fontFamily: font.semibold, fontSize: 13, color: colors.textSecondary, width: 52 }}>
                    T{formatToken(row.tokenNo)}
                  </Text>
                  <Text style={{ fontFamily: font.semibold, fontSize: 14, color: colors.text, flex: 1 }}>
                    × {row.qty}
                    {row.notes ? ` · ${row.notes}` : ''}
                  </Text>
                  <Pressable
                    onPress={() => void marDone(row.itemId)}
                    accessibilityRole="button"
                    accessibilityLabel={`Done ${item.name} for token ${row.tokenNo}`}
                    disabled={busy === row.itemId}
                    hitSlop={6}
                    style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: colors.bgSecondary }}
                  >
                    <Ionicons name="checkmark" size={14} color={colors.text} />
                    <Text style={{ fontFamily: font.medium, fontSize: 11, color: colors.text }}>
                      {busy === row.itemId ? '…' : 'Done'}
                    </Text>
                  </Pressable>
                </View>
              ))}
            </View>
          </Card>
        ))}
      </View>
    </Screen>
  );
}
