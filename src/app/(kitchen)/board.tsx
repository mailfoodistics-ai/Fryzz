import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Badge, Button, Card, EmptyState, Header, Screen, SectionTitle, Txt } from '@/components/ui';
import { addMade, finishItem, finishToken, kitchenBoard, kitchenDemand, type FlowToken } from '@/data/kitchenFlow';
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
 * One kitchen screen. The top card says what to make in total. The token cards
 * below say who gets what: item name, quantity, token number, and the buttons
 * to mark part or all of an item as made.
 */
export default function KitchenBoardScreen() {
  const { colors } = useTheme();
  const user = useAuth((state) => state.user);
  const sync = useSync((state) => state.sync);
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const board = useQuery({ queryKey: ['kitchenBoard'], queryFn: kitchenBoard, refetchInterval: 4000 });
  const demand = useQuery({ queryKey: ['kitchenDemand'], queryFn: kitchenDemand, refetchInterval: 4000 });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['kitchenBoard'] });
    await queryClient.invalidateQueries({ queryKey: ['kitchenDemand'] });
    await queryClient.invalidateQueries({ queryKey: ['liveTokens'] });
    await queryClient.invalidateQueries({ queryKey: ['serveTokens'] });
    await queryClient.invalidateQueries({ queryKey: ['billTokens'] });
    void sync();
  };

  const run = async (key: string, job: () => Promise<unknown>) => {
    if (!user || busy) return;
    setBusy(key);
    setError(null);
    try {
      await job();
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update the item.');
    } finally {
      setBusy(null);
    }
  };

  const tokens = board.data ?? [];
  const makeQty = tokens.reduce((sum, token) => sum + token.makeQty, 0);
  const total = (demand.data ?? []).reduce((sum, row) => sum + row.qty, 0);

  return (
    <Screen padded scroll>
      <Header title="Kitchen" subtitle={tokens.length ? `${tokens.length} orders · ${makeQty} portions to make` : 'Nothing to make'} />

      {error ? <Txt variant="small" tone="error" style={{ marginBottom: spacing.sm }}>{error}</Txt> : null}

      <SectionTitle title="To make" action={<Txt variant="smallStrong" tone="brand">{total}</Txt>} />
      <Card style={{ gap: spacing.xs }}>
        {(demand.data ?? []).length === 0 ? (
          <Txt variant="small" tone="muted">All orders are made.</Txt>
        ) : null}
        {(demand.data ?? []).map((row) => (
          <View key={row.name} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 5 }}>
            <Text style={{ fontFamily: font.semibold, fontSize: 15, color: colors.text, flex: 1, minWidth: 0 }} numberOfLines={1}>
              {row.name}
            </Text>
            <View style={{ minWidth: 42, height: 28, borderRadius: 8, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 }}>
              <Text style={{ fontFamily: font.bold, fontSize: 15, color: '#202321' }}>{row.qty}</Text>
            </View>
          </View>
        ))}
      </Card>

      <SectionTitle title="Orders" action={<Txt variant="small" tone="muted">{tokens.length} open</Txt>} />
      {!board.isLoading && tokens.length === 0 ? (
        <EmptyState icon="checkmark-circle-outline" title="All clear" message="New orders appear here by themselves." />
      ) : null}

      <View style={{ gap: spacing.md }}>
        {tokens.map((token) => (
          <TokenCard
            key={token.id}
            token={token}
            busy={busy}
            onAdd={(itemId) => void run(itemId, () => addMade(itemId, user!))}
            onFinishItem={(itemId) => void run(itemId, () => finishItem(itemId, user!))}
            onFinishToken={() => void run(token.id, () => finishToken(token.id, user!))}
          />
        ))}
      </View>

      {tokens.length ? (
        <>
          <SectionTitle title="How it works" />
          <Txt variant="small" tone="muted">
            Tap +1 for each portion you make, or All for the rest of that item. A token leaves this list when every item is
            made, and the waiter serves it. If the waiter adds items, the token comes back with the new quantity.
          </Txt>
        </>
      ) : null}
    </Screen>
  );
}

function TokenCard({
  token,
  busy,
  onAdd,
  onFinishItem,
  onFinishToken,
}: {
  token: FlowToken;
  busy: string | null;
  onAdd: (itemId: string) => void;
  onFinishItem: (itemId: string) => void;
  onFinishToken: () => void;
}) {
  const { colors } = useTheme();
  return (
    <Card style={{ gap: spacing.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
        <View style={{ width: 48, height: 48, borderRadius: radius.md, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontFamily: font.bold, fontSize: 18, color: colors.text }}>{formatToken(token.tokenNo)}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt variant="bodyStrong" numberOfLines={1}>Token {formatToken(token.tokenNo)}</Txt>
          <Txt variant="small" tone="muted" numberOfLines={1}>
            {clock(token.createdAt)} · {token.makeQty} to make
          </Txt>
        </View>
        <Badge label={token.doneQty > 0 ? 'Started' : 'New'} tone={token.doneQty > 0 ? 'warning' : 'neutral'} size="sm" />
      </View>

      <View style={{ gap: spacing.xs }}>
        {token.items.map((item) => {
          const left = item.qty - item.doneQty;
          const done = left <= 0;
          return (
            <View
              key={item.id}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: spacing.sm,
                paddingVertical: 6,
                borderBottomWidth: 1,
                borderBottomColor: colors.border,
              }}
            >
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontFamily: font.semibold, fontSize: 14, color: done ? colors.textSecondary : colors.text }} numberOfLines={1}>
                  {item.name} × {item.qty}
                </Text>
                <Text style={{ fontFamily: font.medium, fontSize: 11, color: done ? colors.success : colors.textSecondary }} numberOfLines={1}>
                  {done ? 'All made' : `Made ${item.doneQty} of ${item.qty}${item.variant ? ` · ${item.variant}` : ''}${item.notes ? ` · ${item.notes}` : ''}`}
                </Text>
              </View>
              {done ? (
                <Ionicons name="checkmark-circle" size={20} color={colors.success} />
              ) : (
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Pressable
                    onPress={() => onAdd(item.id)}
                    disabled={busy === item.id}
                    accessibilityRole="button"
                    accessibilityLabel={`One more ${item.name} for token ${token.tokenNo}`}
                    style={({ pressed }) => ({
                      minWidth: 44,
                      height: 34,
                      borderRadius: radius.sm,
                      backgroundColor: colors.bgSecondary,
                      alignItems: 'center',
                      justifyContent: 'center',
                      opacity: busy === item.id ? 0.5 : pressed ? 0.75 : 1,
                    })}
                  >
                    <Text style={{ fontFamily: font.semibold, fontSize: 12, color: colors.text }}>+1</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => onFinishItem(item.id)}
                    disabled={busy === item.id}
                    accessibilityRole="button"
                    accessibilityLabel={`All ${item.name} done for token ${token.tokenNo}`}
                    style={({ pressed }) => ({
                      minWidth: 44,
                      height: 34,
                      paddingHorizontal: 10,
                      borderRadius: radius.sm,
                      backgroundColor: colors.brand,
                      alignItems: 'center',
                      justifyContent: 'center',
                      opacity: busy === item.id ? 0.5 : pressed ? 0.8 : 1,
                    })}
                  >
                    <Text style={{ fontFamily: font.semibold, fontSize: 12, color: '#202321' }}>All</Text>
                  </Pressable>
                </View>
              )}
            </View>
          );
        })}
      </View>

      <Button
        title="All items done"
        icon="checkmark-done-outline"
        size="sm"
        variant="outline"
        loading={busy === token.id}
        disabled={!!busy}
        onPress={onFinishToken}
      />
    </Card>
  );
}
