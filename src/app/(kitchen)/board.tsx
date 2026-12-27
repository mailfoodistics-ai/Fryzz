import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { Button, Card, Chip, EmptyState, Header, Screen, Txt } from '@/components/ui';
import { addMade, finishItem, finishToken, kitchenBoard, kitchenDemand, type FlowToken } from '@/data/kitchenFlow';
import { formatToken } from '@/lib/token';
import { useAuth } from '@/state/auth';
import { requestLivePull } from '@/sync/livePull';
import { useSync } from '@/state/sync';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

function clock(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

type Filter = 'all' | 'new' | 'making';

/**
 * The kitchen board. It keeps the small space: the total to make sits in one
 * row of pills, and the orders fill two columns with a +1 and an All button on
 * every item. A cook can read 100 tokens without long scrolling.
 */
export default function KitchenBoardScreen() {
  const { colors } = useTheme();
  const user = useAuth((state) => state.user);
  const sync = useSync((state) => state.sync);
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>('all');

  const board = useQuery({ queryKey: ['kitchenBoard'], queryFn: kitchenBoard });
  const demand = useQuery({ queryKey: ['kitchenDemand'], queryFn: kitchenDemand });
  const online = useSync((state) => state.online);

  // The kitchen must never wait for the realtime socket alone. On open and
  // every few seconds it reads what the other phones sent, so a new order
  // shows here even if an event was missed.
  useEffect(() => {
    void useSync.getState().sync();
    requestLivePull({ full: true });
    const timer = setInterval(() => {
      if (!useSync.getState().online) return;
      void useSync.getState().sync();
      requestLivePull({ full: true });
    }, 4000);
    return () => clearInterval(timer);
  }, []);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['kitchenBoard'] });
    await queryClient.invalidateQueries({ queryKey: ['kitchenDemand'] });
    await queryClient.invalidateQueries({ queryKey: ['liveTokens'] });
    await queryClient.invalidateQueries({ queryKey: ['billTokens'] });
    await queryClient.invalidateQueries({ queryKey: ['serveTokens'] });
    await queryClient.invalidateQueries({ queryKey: ['staffHistory'] });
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

  if (!online) {
    return (
      <Screen padded scroll>
        <Header title="Kitchen" subtitle="No internet" />
        <EmptyState icon="cloud-offline-outline" title="No internet" message="Connect to the internet to use FRYZ. Orders, billing and the kitchen need a live connection." />
      </Screen>
    );
  }

  const all = board.data ?? [];
  const tokens = all.filter((token) =>
    filter === 'all' ? true : filter === 'new' ? token.doneQty === 0 : token.doneQty > 0,
  );
  const makeQty = all.reduce((sum, token) => sum + token.makeQty, 0);
  const total = (demand.data ?? []).reduce((sum, row) => sum + row.qty, 0);

  return (
    <Screen padded scroll>
      <Header
        title="Kitchen"
        subtitle={all.length ? `${all.length} orders · ${makeQty} to make` : 'Nothing to make'}
        right={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Pressable onPress={() => void refresh()} hitSlop={8}>
              <Ionicons name="refresh-outline" size={22} color={colors.text} />
            </Pressable>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={{ fontFamily: font.bold, fontSize: 20, color: colors.text }}>{makeQty}</Text>
              <Text style={{ fontFamily: font.medium, fontSize: 10, color: colors.textSecondary }}>PORTIONS</Text>
            </View>
          </View>
        }
      />

      {error ? <Txt variant="small" tone="error" style={{ marginBottom: spacing.sm }}>{error}</Txt> : null}

      {(demand.data ?? []).length ? (
        // One box holds every item name and its number. The names wrap inside
        // the box, so the cook never has to swipe the row to the side.
        <Card padded={false} style={{ padding: spacing.sm, marginBottom: spacing.sm }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {(demand.data ?? []).map((row) => (
              <View
                key={row.name}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                  paddingLeft: 8,
                  paddingRight: 5,
                  paddingVertical: 4,
                  borderRadius: radius.pill,
                  backgroundColor: colors.brand,
                  maxWidth: '100%',
                }}
              >
                <Text style={{ fontFamily: font.semibold, fontSize: 12, color: '#202321', flexShrink: 1 }} numberOfLines={1}>
                  {row.name}
                </Text>
                <View style={{ minWidth: 18, height: 18, borderRadius: 9, backgroundColor: '#202321', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
                  <Text style={{ fontFamily: font.bold, fontSize: 10, color: colors.brand }}>{row.qty}</Text>
                </View>
              </View>
            ))}
            <View
              style={{
                paddingHorizontal: 9,
                paddingVertical: 4,
                borderRadius: radius.pill,
                backgroundColor: colors.bgSecondary,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ fontFamily: font.bold, fontSize: 12, color: colors.text }}>{total} total</Text>
            </View>
          </View>
        </Card>
      ) : null}

      <View style={{ flexDirection: 'row', gap: 6, marginBottom: spacing.sm, alignItems: 'center' }}>
        <Chip label="All" active={filter === 'all'} onPress={() => setFilter('all')} />
        <Chip label="New" active={filter === 'new'} onPress={() => setFilter('new')} />
        <Chip label="Making" active={filter === 'making'} onPress={() => setFilter('making')} />
        <Text style={{ marginLeft: 'auto', fontFamily: font.semibold, fontSize: 11, color: colors.textSecondary }}>
          {tokens.length}
        </Text>
      </View>

      {!board.isLoading && all.length === 0 ? (
        <EmptyState icon="checkmark-circle-outline" title="All clear" message="New orders appear here by themselves." />
      ) : null}

      {!board.isLoading && all.length > 0 && tokens.length === 0 ? (
        <Txt variant="small" tone="muted">No token in this filter.</Txt>
      ) : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: spacing.sm }}>
        {tokens.map((token) => (
          <View key={token.id} style={{ width: '48.6%' }}>
            <TokenCard
              token={token}
              busy={busy}
              onAdd={(itemId) => void run(itemId, () => addMade(itemId, user!))}
              onFinishItem={(itemId) => void run(itemId, () => finishItem(itemId, user!))}
              onFinishToken={() => void run(token.id, () => finishToken(token.id, user!))}
            />
          </View>
        ))}
      </View>

      {all.length ? (
        <Txt variant="small" tone="muted" style={{ marginTop: spacing.lg }}>
          Tap +1 for each portion, or All for the rest of that item. A token leaves this list when every item is made.
          When the waiter adds food, the token comes back with the new quantity.
        </Txt>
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
  const started = token.doneQty > 0;
  return (
    <View
      style={{
        backgroundColor: colors.card,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: started ? colors.brand : colors.border,
        padding: spacing.sm,
        gap: 6,
        // Every card keeps the same height, so a token with one item and a
        // token with five items take the same space. The items scroll inside.
        height: 240,
        justifyContent: 'space-between',
      }}
    >
      <View style={{ gap: 6, flex: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Text style={{ fontFamily: font.bold, fontSize: 18, color: colors.text }}>{formatToken(token.tokenNo)}</Text>
        <Text style={{ fontFamily: font.medium, fontSize: 10, color: colors.textSecondary, flex: 1 }} numberOfLines={1}>
          {clock(token.createdAt)}
        </Text>
        <View
          style={{
            paddingHorizontal: 6,
            paddingVertical: 2,
            borderRadius: radius.pill,
            backgroundColor: started ? '#F7E7CE' : colors.bgSecondary,
          }}
        >
          <Text style={{ fontFamily: font.bold, fontSize: 9, color: started ? colors.warning : colors.textSecondary }}>
            {token.makeQty} {started ? 'LEFT' : 'NEW'}
          </Text>
        </View>
      </View>

      <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
      {token.items.map((item) => {
        const left = item.qty - item.doneQty;
        const done = left <= 0;
        return (
          <View
            key={item.id}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 1 }}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text
                style={{ fontFamily: font.bold, fontSize: 13, color: done ? colors.textSecondary : colors.text }}
                numberOfLines={2}
              >
                {item.qty} × {item.name}
              </Text>
              {item.variant || item.notes ? (
                <Text style={{ fontFamily: font.medium, fontSize: 10, color: colors.textSecondary }} numberOfLines={1}>
                  {[item.variant, item.notes].filter(Boolean).join(' · ')}
                </Text>
              ) : null}
            </View>
            {done ? (
              <Ionicons name="checkmark-circle" size={16} color={colors.success} />
            ) : (
              <View style={{ flexDirection: 'row', gap: 4 }}>
                <Pressable
                  onPress={() => onAdd(item.id)}
                  disabled={busy === item.id}
                  accessibilityRole="button"
                  accessibilityLabel={`One more ${item.name} for token ${token.tokenNo}`}
                  style={({ pressed }) => ({
                    width: 30,
                    height: 28,
                    borderRadius: 7,
                    backgroundColor: colors.bgSecondary,
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: busy === item.id ? 0.5 : pressed ? 0.75 : 1,
                  })}
                >
                  <Text style={{ fontFamily: font.bold, fontSize: 12, color: colors.text }}>+1</Text>
                </Pressable>
                <Pressable
                  onPress={() => onFinishItem(item.id)}
                  disabled={busy === item.id}
                  accessibilityRole="button"
                  accessibilityLabel={`All ${item.name} done for token ${token.tokenNo}`}
                  style={({ pressed }) => ({
                    minWidth: 32,
                    height: 28,
                    paddingHorizontal: 5,
                    borderRadius: 7,
                    backgroundColor: colors.brand,
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: busy === item.id ? 0.5 : pressed ? 0.8 : 1,
                  })}
                >
                  <Text style={{ fontFamily: font.bold, fontSize: 11, color: '#202321' }}>All</Text>
                </Pressable>
              </View>
            )}
          </View>
        );
      })}
      </ScrollView>
      </View>

      <Button
        title="All done"
        icon="checkmark-done-outline"
        size="sm"
        variant="outline"
        loading={busy === token.id}
        disabled={!!busy}
        onPress={onFinishToken}
      />
    </View>
  );
}
