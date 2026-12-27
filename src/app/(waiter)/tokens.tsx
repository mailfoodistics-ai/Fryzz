import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ProductBrowser, type AddPayload } from '@/components/ProductBrowser';
import { Badge, Button, Card, EmptyState, Header, Screen, Sheet, Txt } from '@/components/ui';
import { billTokens, liveTokens, serveTokenItems, type FlowToken } from '@/data/kitchenFlow';
import { appendItems } from '@/data/orders';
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

function stageOf(token: FlowToken): { label: string; tone: 'neutral' | 'warning' | 'success' | 'brand' } {
  if (token.allServed) return { label: 'Served', tone: 'success' };
  if (token.allDone) return { label: 'Ready', tone: 'brand' };
  if (token.doneQty > 0) return { label: 'Making', tone: 'warning' };
  return { label: 'New', tone: 'neutral' };
}

/**
 * The waiter live list. It shows the tokens that still need something: food from
 * the kitchen, or the guest still eats. A fully served token leaves this list
 * and waits in Add items and Bill.
 */
export default function WaiterLiveScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const user = useAuth((state) => state.user);
  const sync = useSync((state) => state.sync);
  const queryClient = useQueryClient();

  const tokens = useQuery({ queryKey: ['liveTokens'], queryFn: liveTokens, refetchInterval: 1500 });
  const served = useQuery({ queryKey: ['billTokens'], queryFn: billTokens, refetchInterval: 1500 });

  const [addFor, setAddFor] = useState<FlowToken | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState(0);

  const live = (tokens.data ?? []).filter((token) => !token.allServed);
  const waiting = served.data ?? [];

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['liveTokens'] });
    await queryClient.invalidateQueries({ queryKey: ['billTokens'] });
    await queryClient.invalidateQueries({ queryKey: ['serveTokens'] });
    await queryClient.invalidateQueries({ queryKey: ['kitchenBoard'] });
    await queryClient.invalidateQueries({ queryKey: ['kitchenDemand'] });
    void sync();
  };

  const openAdd = (token: FlowToken) => {
    setAddFor(token);
    setAdded(0);
    setError(null);
  };

  const addItem = async (payload: AddPayload) => {
    if (!addFor || !user || busy) return;
    setBusy(addFor.id);
    setError(null);
    try {
      await appendItems(
        addFor.id,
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
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add the item.');
    } finally {
      setBusy(null);
    }
  };

  const serveAll = async (token: FlowToken) => {
    if (!user || busy) return;
    setBusy(token.id);
    setError(null);
    try {
      await serveTokenItems(token.id, user);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not serve the token.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen padded scroll>
      <Header title="Live orders" subtitle={live.length ? `${live.length} open` : 'All served'} />

      <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md }}>
        <QuickTile icon="add-circle" label="Billing" accent onPress={() => router.push('/new' as never)} />
        <QuickTile
          icon="add"
          label="Add items"
          count={waiting.length}
          onPress={() => router.push('/serve' as never)}
        />
        <QuickTile icon="cash-outline" label="Bill" count={waiting.length} onPress={() => router.push('/bill' as never)} />
      </View>

      {error ? (
        <Txt variant="small" tone="error" style={{ marginBottom: spacing.sm }}>{error}</Txt>
      ) : null}

      {!tokens.isLoading && live.length === 0 ? (
        <EmptyState
          icon="checkmark-done-outline"
          title="No live orders"
          message="Tap Billing to start an order. A served token waits in Add items and Bill."
        />
      ) : null}

      <View style={{ gap: spacing.sm }}>
        {live.map((token) => {
          const stage = stageOf(token);
          return (
            <Card key={token.id} style={{ gap: spacing.sm }} onPress={() => router.push(`/(waiter)/token?id=${token.id}` as never)}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <View style={{ width: 46, height: 46, borderRadius: radius.md, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontFamily: font.bold, fontSize: 17, color: colors.text }}>{formatToken(token.tokenNo)}</Text>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontFamily: font.semibold, fontSize: 15, color: colors.text }} numberOfLines={1}>
                    Token {formatToken(token.tokenNo)}
                  </Text>
                  <Text style={{ fontFamily: font.medium, fontSize: 11, color: colors.textSecondary }} numberOfLines={1}>
                    {clock(token.createdAt)} · {token.totalQty} items · {formatPaise(token.totalPaise)}
                  </Text>
                </View>
                <Badge label={stage.label} tone={stage.tone} size="sm" />
              </View>

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {token.items.map((item) => {
                  const made = item.doneQty >= item.qty;
                  const servedItem = item.servedQty >= item.qty;
                  return (
                    <View
                      key={item.id}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 4,
                        paddingHorizontal: 8,
                        paddingVertical: 4,
                        borderRadius: radius.sm,
                        backgroundColor: servedItem ? '#DDEBE3' : made ? '#F6E7CB' : colors.bgSecondary,
                      }}
                    >
                      <Text style={{ fontFamily: font.semibold, fontSize: 12, color: servedItem ? colors.success : colors.text }} numberOfLines={1}>
                        {item.qty}× {item.name}
                      </Text>
                      {servedItem ? (
                        <Ionicons name="checkmark" size={12} color={colors.success} />
                      ) : made ? (
                        <Text style={{ fontFamily: font.bold, fontSize: 10, color: colors.brandDark }}>READY</Text>
                      ) : (
                        <Text style={{ fontFamily: font.medium, fontSize: 10, color: colors.textSecondary }}>
                          {item.doneQty}/{item.qty}
                        </Text>
                      )}
                    </View>
                  );
                })}
              </View>

              <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                {token.serveQty > 0 ? (
                  <Button
                    title={`Serve ${token.serveQty}`}
                    icon="checkmark-done"
                    size="sm"
                    style={{ flex: 1 }}
                    loading={busy === token.id}
                    disabled={!!busy}
                    onPress={() => void serveAll(token)}
                  />
                ) : null}
                <Button
                  title="Add items"
                  icon="add"
                  size="sm"
                  variant="outline"
                  style={{ flex: 1 }}
                  onPress={() => openAdd(token)}
                />
              </View>
            </Card>
          );
        })}
      </View>

      <Sheet
        visible={!!addFor}
        onClose={() => setAddFor(null)}
        title={addFor ? `Add items · token ${formatToken(addFor.tokenNo)}` : ''}
        tall
        footer={<Button title={added ? `Done · ${added} added` : 'Close'} onPress={() => setAddFor(null)} />}
      >
        {error ? (
          <Txt variant="small" tone="error" style={{ marginBottom: spacing.sm }}>{error}</Txt>
        ) : added ? (
          <Txt variant="small" tone="success" style={{ marginBottom: spacing.sm }}>
            {added} {added === 1 ? 'item' : 'items'} added. The kitchen sees the new quantity.
          </Txt>
        ) : (
          <Txt variant="small" tone="muted" style={{ marginBottom: spacing.sm }}>Tap an item to add it to this token.</Txt>
        )}
        {addFor ? <ProductBrowser columns={2} onAdd={(payload) => void addItem(payload)} /> : null}
      </Sheet>
    </Screen>
  );
}

function QuickTile({
  icon,
  label,
  onPress,
  accent,
  count,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  accent?: boolean;
  count?: number;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={count ? `${label}, ${count}` : label}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 62,
        borderRadius: radius.lg,
        backgroundColor: accent ? colors.brand : colors.card,
        borderWidth: accent ? 0 : 1,
        borderColor: colors.border,
        padding: spacing.sm,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <View>
        <Ionicons name={icon} size={20} color={accent ? '#202321' : colors.brandDark} />
        {count ? (
          <View
            style={{
              position: 'absolute',
              top: -6,
              right: -10,
              minWidth: 18,
              height: 18,
              borderRadius: 9,
              paddingHorizontal: 4,
              backgroundColor: accent ? colors.text : colors.brand,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={{ fontFamily: font.bold, fontSize: 10, color: accent ? colors.brand : '#202321' }}>{count}</Text>
          </View>
        ) : null}
      </View>
      <Text style={{ fontFamily: font.semibold, fontSize: 11, color: accent ? '#202321' : colors.text }} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}
