import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Badge, Button, Card, EmptyState, Header, Screen, SectionTitle, Txt } from '@/components/ui';
import { kitchenOrderBoard, setItemDone, setOrderDone, type LiveToken } from '@/data/kitchenFlow';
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

export default function KitchenBoardScreen() {
  const { colors } = useTheme();
  const user = useAuth((state) => state.user);
  const sync = useSync((state) => state.sync);
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const board = useQuery({ queryKey: ['kitchenOrderBoard'], queryFn: kitchenOrderBoard, refetchInterval: 4000 });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['kitchenOrderBoard'] });
    await queryClient.invalidateQueries({ queryKey: ['kitchenItemDemand'] });
    await queryClient.invalidateQueries({ queryKey: ['kitchenQueue'] });
    await queryClient.invalidateQueries({ queryKey: ['liveTokens'] });
    await queryClient.invalidateQueries({ queryKey: ['readyTokens'] });
    void sync();
  };

  const markItem = async (token: LiveToken, itemId: string, done: boolean) => {
    if (!user || busy) return;
    setBusy(itemId);
    setError(null);
    try {
      await setItemDone(itemId, done, user);
      if (done) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not mark the item.');
    } finally {
      setBusy(null);
    }
  };

  const finishToken = async (token: LiveToken) => {
    if (!user || busy) return;
    setBusy(token.id);
    setError(null);
    try {
      await setOrderDone(token.id, user);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not finish the token.');
    } finally {
      setBusy(null);
    }
  };

  const orders = board.data ?? [];
  const itemsLeft = orders.reduce((sum, token) => sum + token.items.filter((item) => !item.done).length, 0);

  return (
    <Screen padded scroll>
      <Header title="Kitchen" subtitle={orders.length ? `${orders.length} orders · ${itemsLeft} items to make` : 'Nothing to make'} />

      {error ? (
        <Txt variant="small" tone="error" style={{ marginBottom: spacing.sm }}>{error}</Txt>
      ) : null}

      {orders.length === 0 ? (
        <EmptyState icon="checkmark-circle-outline" title="All clear" message="New orders appear here by themselves." />
      ) : null}

      <View style={{ gap: spacing.md }}>
        {orders.map((token) => (
          <Card key={token.id}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <View style={{ width: 54, height: 46, borderRadius: radius.md, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: font.bold, fontSize: 19, color: colors.text }}>{formatToken(token.tokenNo)}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Txt variant="bodyStrong">Token {formatToken(token.tokenNo)}</Txt>
                <Txt variant="small" tone="muted">
                  {clock(token.createdAt)} · {token.doneCount}/{token.itemCount} made
                </Txt>
              </View>
              <Badge label={token.status === 'preparing' ? 'Started' : 'New'} tone={token.status === 'preparing' ? 'warning' : 'neutral'} size="sm" />
            </View>

            <View style={{ marginTop: spacing.sm, gap: spacing.xs }}>
              {token.items.map((item) => (
                <Pressable
                  key={item.id}
                  onPress={() => void markItem(token, item.id, !item.done)}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.done ? 'Undo' : 'Done'} ${item.name}`}
                  disabled={busy === item.id}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: spacing.sm,
                    paddingVertical: spacing.xs,
                    borderBottomWidth: 1,
                    borderBottomColor: colors.border,
                  }}
                >
                  <Ionicons
                    name={item.done ? 'checkmark-circle' : 'ellipse-outline'}
                    size={22}
                    color={item.done ? colors.success : colors.textSecondary}
                  />
                  <View style={{ flex: 1 }}>
                    <Text
                      style={{
                        fontFamily: item.done ? font.regular : font.semibold,
                        fontSize: 15,
                        color: item.done ? colors.textSecondary : colors.text,
                        textDecorationLine: item.done ? 'line-through' : 'none',
                      }}
                    >
                      {item.name} × {item.qty}
                    </Text>
                    {item.variant || item.notes ? (
                      <Txt variant="small" tone="muted">
                        {[item.variant, item.notes].filter(Boolean).join(' · ')}
                      </Txt>
                    ) : null}
                  </View>
                  <Text style={{ fontFamily: font.medium, fontSize: 11, color: colors.textSecondary }}>
                    {busy === item.id ? 'Saving…' : item.done ? 'Done' : 'Tap'}
                  </Text>
                </Pressable>
              ))}
            </View>

            <Button
              title="All items done"
              icon="checkmark-done-outline"
              size="sm"
              variant="outline"
              style={{ marginTop: spacing.sm }}
              loading={busy === token.id}
              disabled={!!busy}
              onPress={() => void finishToken(token)}
            />
          </Card>
        ))}
      </View>

      {orders.length ? (
        <>
          <SectionTitle title="How it works" />
          <Txt variant="small" tone="muted">
            Tap an item when it is made. When every item is done, the token moves to the waiter phone and the waiter
            serves it. Wrong tap? Tap the item again to undo.
          </Txt>
        </>
      ) : null}
    </Screen>
  );
}
