import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { ProductBrowser, type AddPayload } from '@/components/ProductBrowser';
import { Button, Card, EmptyState, Header, Screen, Sheet, Txt } from '@/components/ui';
import { billTokens, type FlowToken } from '@/data/kitchenFlow';
import { appendItems } from '@/data/orders';
import { formatPaise } from '@/lib/money';
import { formatToken } from '@/lib/token';
import { useAuth } from '@/state/auth';
import { useSync } from '@/state/sync';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

/**
 * The served tokens that can still take food. Add items puts the token back in
 * Live and sends the new quantity to the kitchen. Bill starts the money.
 */
export default function WaiterAddItemsScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const user = useAuth((state) => state.user);
  const sync = useSync((state) => state.sync);
  const queryClient = useQueryClient();

  const served = useQuery({ queryKey: ['billTokens'], queryFn: billTokens, refetchInterval: 1500 });

  const [addFor, setAddFor] = useState<FlowToken | null>(null);
  const [added, setAdded] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const tokens = served.data ?? [];

  const addItem = async (payload: AddPayload) => {
    if (!addFor || !user || busy) return;
    setBusy(true);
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
      await queryClient.invalidateQueries({ queryKey: ['billTokens'] });
      await queryClient.invalidateQueries({ queryKey: ['liveTokens'] });
      await queryClient.invalidateQueries({ queryKey: ['kitchenBoard'] });
      void sync();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add the item.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen padded scroll>
      <Header
        title="Add items"
        subtitle={tokens.length ? `${tokens.length} served tokens` : 'Nothing served now'}
        onBack={() => router.back()}
      />

      {error ? <Txt variant="small" tone="error" style={{ marginBottom: spacing.sm }}>{error}</Txt> : null}

      {!served.isLoading && tokens.length === 0 ? (
        <EmptyState
          icon="add-circle-outline"
          title="No served token"
          message="A token comes here when every item is served. Then you can add items or bill it."
        />
      ) : null}

      <View style={{ gap: spacing.sm }}>
        {tokens.map((token) => (
          <Card key={token.id} style={{ gap: spacing.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <View style={{ width: 46, height: 46, borderRadius: radius.md, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: font.bold, fontSize: 17, color: colors.text }}>{formatToken(token.tokenNo)}</Text>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={{ fontFamily: font.semibold, fontSize: 15, color: colors.text }} numberOfLines={1}>
                  Token {formatToken(token.tokenNo)}
                </Text>
                <Text style={{ fontFamily: font.medium, fontSize: 11, color: colors.textSecondary }} numberOfLines={1}>
                  {token.totalQty} items served · {formatPaise(token.totalPaise)}
                </Text>
              </View>
            </View>

            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <Button
                title="Add items"
                icon="add"
                size="sm"
                style={{ flex: 1 }}
                onPress={() => {
                  setAddFor(token);
                  setAdded(0);
                  setError(null);
                }}
              />
              <Button
                title="Bill"
                icon="cash-outline"
                size="sm"
                variant="outline"
                style={{ flex: 1 }}
                onPress={() => router.push(`/(waiter)/token?id=${token.id}&bill=1` as never)}
              />
            </View>
          </Card>
        ))}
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
            {added} {added === 1 ? 'item' : 'items'} added. The token is back in Live and the kitchen sees the new quantity.
          </Txt>
        ) : (
          <Txt variant="small" tone="muted" style={{ marginBottom: spacing.sm }}>Tap an item to add it to this token.</Txt>
        )}
        {addFor ? <ProductBrowser columns={2} onAdd={(payload) => void addItem(payload)} /> : null}
      </Sheet>
    </Screen>
  );
}
