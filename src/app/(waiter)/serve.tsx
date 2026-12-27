import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Badge, Button, Card, EmptyState, Header, Screen, SectionTitle, Txt } from '@/components/ui';
import { addServed, finishServed, serveTokenItems, serveTokens, type FlowToken } from '@/data/kitchenFlow';
import { formatPaise } from '@/lib/money';
import { formatToken } from '@/lib/token';
import { useAuth } from '@/state/auth';
import { useSync } from '@/state/sync';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

export default function WaiterServeScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const user = useAuth((state) => state.user);
  const sync = useSync((state) => state.sync);
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const serve = useQuery({ queryKey: ['serveTokens'], queryFn: serveTokens, refetchInterval: 4000 });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['serveTokens'] });
    await queryClient.invalidateQueries({ queryKey: ['billTokens'] });
    await queryClient.invalidateQueries({ queryKey: ['liveTokens'] });
    void sync();
  };

  const run = async (key: string, job: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(key);
    setError(null);
    try {
      await job();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update the token.');
    } finally {
      setBusy(null);
    }
  };

  const tokens = serve.data ?? [];
  const left = tokens.reduce((sum, token) => sum + token.serveQty, 0);

  return (
    <Screen padded scroll>
      <Header title="Serve" subtitle={left ? `${left} portions to hand over` : 'Nothing ready now'} />

      {error ? (
        <Txt variant="small" tone="error" style={{ marginBottom: spacing.sm }}>{error}</Txt>
      ) : null}

      {!serve.isLoading && tokens.length === 0 ? (
        <EmptyState
          icon="checkmark-done-outline"
          title="No ready tokens"
          message="A token comes here when the kitchen made every item. Served tokens move to Bill."
        />
      ) : null}

      <View style={{ gap: spacing.md }}>
        {tokens.map((token) => (
          <Card key={token.id} style={{ gap: spacing.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <View style={{ width: 48, height: 48, borderRadius: radius.md, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: font.bold, fontSize: 18, color: colors.text }}>{formatToken(token.tokenNo)}</Text>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt variant="bodyStrong" numberOfLines={1}>Token {formatToken(token.tokenNo)}</Txt>
                <Txt variant="small" tone="muted" numberOfLines={1}>
                  {token.serveQty} to serve · {formatPaise(token.totalPaise)}
                </Txt>
              </View>
              <Badge label="Ready" tone="brand" size="sm" />
            </View>

            <View style={{ gap: spacing.xs }}>
              {token.items.map((item) => {
                const remaining = item.doneQty - item.servedQty;
                const finished = remaining <= 0;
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
                      <Text style={{ fontFamily: font.semibold, fontSize: 14, color: finished ? colors.textSecondary : colors.text }} numberOfLines={1}>
                        {item.name} × {item.qty}
                      </Text>
                      <Text style={{ fontFamily: font.medium, fontSize: 11, color: finished ? colors.success : colors.textSecondary }}>
                        {finished ? 'All served' : `Served ${item.servedQty} of ${item.doneQty} made`}
                      </Text>
                    </View>
                    {finished ? (
                      <Ionicons name="checkmark-circle" size={20} color={colors.success} />
                    ) : (
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        <SmallAction label="+1" disabled={busy === item.id} onPress={() => void run(item.id, () => addServed(item.id, user!))} />
                        <SmallAction label="All" disabled={busy === item.id} onPress={() => void run(item.id, () => finishServed(item.id, user!))} />
                      </View>
                    )}
                  </View>
                );
              })}
            </View>

            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <Button
                title="Serve all"
                icon="checkmark-done"
                size="sm"
                style={{ flex: 1 }}
                loading={busy === token.id}
                disabled={!!busy}
                onPress={() => void run(token.id, () => serveTokenItems(token.id, user!))}
              />
              <Button
                title="Bill"
                variant="outline"
                icon="cash-outline"
                size="sm"
                style={{ flex: 1 }}
                onPress={() => router.push('/bill' as never)}
              />
            </View>
          </Card>
        ))}
      </View>

      {tokens.length ? (
        <>
          <SectionTitle title="Partly served" />
          <Txt variant="small" tone="muted">
            Serve 1 portion at a time when the guest takes it in parts. The token goes to Bill only when every portion is
            served.
          </Txt>
        </>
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
      accessibilityLabel={label === '+1' ? 'Serve one more' : 'Serve all'}
      style={({ pressed }) => ({
        minWidth: 46,
        height: 34,
        paddingHorizontal: 10,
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
