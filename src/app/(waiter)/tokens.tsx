import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ProductBrowser, type AddPayload } from '@/components/ProductBrowser';
import { ReceiptSheet } from '@/components/ReceiptSheet';
import { Badge, Button, Card, EmptyState, Header, Screen, SectionTitle, Sheet, Txt } from '@/components/ui';
import { liveTokens, type FlowToken } from '@/data/kitchenFlow';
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

export default function WaiterLiveScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const user = useAuth((state) => state.user);
  const sync = useSync((state) => state.sync);
  const queryClient = useQueryClient();

  const tokens = useQuery({ queryKey: ['liveTokens'], queryFn: liveTokens, refetchInterval: 4000 });

  const [addFor, setAddFor] = useState<FlowToken | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState(0);
  const [receiptFor, setReceiptFor] = useState<string | null>(null);

  const openAdd = (token: FlowToken) => {
    setAddFor(token);
    setAdded(0);
    setError(null);
  };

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
      <Header title="Live orders" subtitle={tokens.data?.length ? `${tokens.data.length} open` : 'No open tokens'} />

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md }}>
        <QuickTile icon="add-circle" label="Billing" accent onPress={() => router.push('/new' as never)} />
        <QuickTile icon="receipt-outline" label="Live orders" onPress={() => router.push('/tokens' as never)} />
        <QuickTile icon="checkmark-done" label="Serve" onPress={() => router.push('/serve' as never)} />
        <QuickTile icon="cash-outline" label="Bill" onPress={() => router.push('/bill' as never)} />
      </View>

      {!tokens.isLoading && !(tokens.data ?? []).length ? (
        <EmptyState icon="receipt-outline" title="No open tokens" message="Tap Billing to start an order." />
      ) : null}

      <View style={{ gap: spacing.sm }}>
        {(tokens.data ?? []).map((token) => {
          const stage = stageOf(token);
          return (
            <Card key={token.id} style={{ gap: spacing.sm }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <View style={{ width: 48, height: 48, borderRadius: radius.md, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontFamily: font.bold, fontSize: 18, color: colors.text }}>{formatToken(token.tokenNo)}</Text>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt variant="bodyStrong" numberOfLines={1}>Token {formatToken(token.tokenNo)}</Txt>
                  <Txt variant="small" tone="muted" numberOfLines={1}>
                    {clock(token.createdAt)} · {token.itemCount} {token.itemCount === 1 ? 'item' : 'items'} · {formatPaise(token.totalPaise)}
                  </Txt>
                </View>
                <Badge label={stage.label} tone={stage.tone} size="sm" />
              </View>

              <View style={{ gap: 4 }}>
                {token.items.map((item) => (
                  <View key={item.id} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                    <Text style={{ fontFamily: font.semibold, fontSize: 13, color: colors.text, flex: 1, minWidth: 0 }} numberOfLines={1}>
                      {item.name} × {item.qty}
                    </Text>
                    <Text style={{ fontFamily: font.medium, fontSize: 11, color: colors.textSecondary }}>
                      made {item.doneQty}/{item.qty} · served {item.servedQty}/{item.qty}
                    </Text>
                  </View>
                ))}
              </View>

              <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                <Button title="Add items" icon="add" size="sm" variant="outline" style={{ flex: 1 }} onPress={() => openAdd(token)} />
                <Button title="Token" icon="print-outline" size="sm" variant="outline" style={{ flex: 1 }} onPress={() => setReceiptFor(token.id)} />
              </View>
            </Card>
          );
        })}
      </View>

      {tokens.data?.length ? (
        <>
          <SectionTitle title="How it works" />
          <Txt variant="small" tone="muted">
            The kitchen marks what it made. Serve gives the food. Bill takes the money. A token can take more items until
            the bill is closed, and the kitchen sees the new quantity at once.
          </Txt>
        </>
      ) : null}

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

      {receiptFor ? (
        <ReceiptSheet orderId={receiptFor} template="token" visible={!!receiptFor} autoPrint={false} onClose={() => setReceiptFor(null)} />
      ) : null}
    </Screen>
  );
}

function QuickTile({
  icon,
  label,
  onPress,
  accent,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  accent?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({
        flexBasis: '47%',
        flexGrow: 1,
        minHeight: 68,
        borderRadius: radius.lg,
        backgroundColor: accent ? colors.brand : colors.card,
        borderWidth: accent ? 0 : 1,
        borderColor: colors.border,
        padding: spacing.sm,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 5,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <Ionicons name={icon} size={21} color={accent ? '#202321' : colors.brandDark} />
      <Text style={{ fontFamily: font.semibold, fontSize: 11, color: accent ? '#202321' : colors.text }} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}
