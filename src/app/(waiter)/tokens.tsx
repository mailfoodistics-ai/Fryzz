import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { ReceiptSheet } from '@/components/ReceiptSheet';
import { Badge, Button, Card, EmptyState, Header, Screen, SectionTitle, Sheet, Txt } from '@/components/ui';
import { liveTokens, type LiveToken } from '@/data/kitchenFlow';
import { formatPaise } from '@/lib/money';
import { formatToken } from '@/lib/token';
import { useSync } from '@/state/sync';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

function clock(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function statusFor(token: LiveToken): { label: string; tone: 'warning' | 'success' | 'neutral' } {
  if (token.status === 'ready') return { label: 'Ready', tone: 'success' };
  if (token.status === 'preparing') return { label: 'Making', tone: 'warning' };
  return { label: 'New', tone: 'neutral' };
}

export default function WaiterTokensScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const [openToken, setOpenToken] = useState<LiveToken | null>(null);
  const [receiptFor, setReceiptFor] = useState<string | null>(null);
  const sync = useSync((state) => state.sync);
  const syncing = useSync((state) => state.syncing);
  const pending = useSync((state) => state.pending);

  // The waiter phone reads the local database. The live sync fills it from the
  // cloud, and this short refetch shows new orders and kitchen taps fast.
  const tokens = useQuery({ queryKey: ['liveTokens'], queryFn: liveTokens, refetchInterval: 4000 });

  const ready = (tokens.data ?? []).filter((token) => token.status === 'ready');
  const making = (tokens.data ?? []).filter((token) => token.status !== 'ready');

  return (
    <Screen padded scroll>
      <Header title="Live tokens" subtitle={tokens.data?.length ? `${tokens.data.length} open` : 'No open tokens'} />

      <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md }}>
        <WaiterAction icon="add-circle" label="New order" accent onPress={() => router.push('/new' as never)} />
        <WaiterAction icon="checkmark-done" label={`Serve${ready.length ? ` · ${ready.length}` : ''}`} onPress={() => router.push('/serve' as never)} />
        <WaiterAction
          icon="cloud-upload-outline"
          label={syncing ? 'Syncing' : pending > 0 ? `${pending} to send` : 'Sync'}
          onPress={() => void sync()}
        />
      </View>

      {ready.length ? (
        <Pressable onPress={() => router.push('/serve' as never)} accessibilityRole="button" style={{ marginBottom: spacing.md }}>
          <Card tone="dark" style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <View style={{ width: 42, height: 42, borderRadius: radius.pill, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="notifications" size={20} color="#202321" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: font.semibold, fontSize: 14, color: '#F7F4EC' }}>
                {ready.length} {ready.length === 1 ? 'token is' : 'tokens are'} ready
              </Text>
              <Text style={{ fontFamily: font.regular, fontSize: 11, color: '#B9BDB4' }}>Tap to open Serve and hand over.</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color="#B9BDB4" />
          </Card>
        </Pressable>
      ) : null}

      <SectionTitle title="Ready to serve" action={<Txt variant="small" tone="muted">{ready.length}</Txt>} />
      {ready.length === 0 ? (
        <Card>
          <Txt variant="small" tone="muted">Nothing ready yet. The kitchen marks items done here.</Txt>
        </Card>
      ) : null}
      <View style={{ gap: spacing.sm }}>
        {ready.map((token) => (
          <Card key={token.id}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <View style={{ width: 44, height: 44, borderRadius: radius.pill, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ fontFamily: font.bold, fontSize: 16, color: colors.text }}>{formatToken(token.tokenNo)}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Txt variant="bodyStrong">Token {formatToken(token.tokenNo)}</Txt>
                <Txt variant="small" tone="muted">
                  {token.itemCount} {token.itemCount === 1 ? 'item' : 'items'} · {formatPaise(token.totalPaise)}
                </Txt>
              </View>
              <Badge label="Ready" tone="success" size="sm" />
            </View>
            <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm }}>
              <Button title="Serve" icon="checkmark-done-outline" onPress={() => router.push('/serve' as never)} style={{ flex: 1 }} size="sm" />
              <Button title="Token" variant="outline" icon="print-outline" size="sm" onPress={() => setReceiptFor(token.id)} style={{ flex: 1 }} />
            </View>
          </Card>
        ))}
      </View>

      <SectionTitle title="In the kitchen" action={<Txt variant="small" tone="muted">{making.length}</Txt>} />
      {making.length === 0 ? (
        <EmptyState icon="flame-outline" title="Kitchen is clear" message="New orders show here as soon as you save them." />
      ) : null}
      <View style={{ gap: spacing.sm }}>
        {making.map((token) => {
          const status = statusFor(token);
          return (
            <Pressable key={token.id} onPress={() => setOpenToken(token)} accessibilityRole="button">
              <Card>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                  <View style={{ width: 44, height: 44, borderRadius: radius.pill, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}>
                    <Text style={{ fontFamily: font.bold, fontSize: 16, color: colors.text }}>{formatToken(token.tokenNo)}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Txt variant="bodyStrong">Token {formatToken(token.tokenNo)}</Txt>
                    <Txt variant="small" tone="muted">
                      {token.doneCount}/{token.itemCount} made · {clock(token.createdAt)} · {formatPaise(token.totalPaise)}
                    </Txt>
                  </View>
                  <Badge label={status.label} tone={status.tone} size="sm" />
                </View>
                <View style={{ marginTop: spacing.sm, gap: 3 }}>
                  {token.items.map((item) => (
                    <View key={item.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Ionicons
                        name={item.done ? 'checkmark-circle' : 'ellipse-outline'}
                        size={14}
                        color={item.done ? colors.success : colors.textSecondary}
                      />
                      <Text style={{ fontFamily: item.done ? font.regular : font.semibold, fontSize: 12, color: item.done ? colors.textSecondary : colors.text, flex: 1 }}>
                        {item.name} × {item.qty}
                      </Text>
                    </View>
                  ))}
                </View>
              </Card>
            </Pressable>
          );
        })}
      </View>

      <Sheet visible={!!openToken} onClose={() => setOpenToken(null)} title={openToken ? `Token ${formatToken(openToken.tokenNo)}` : ''} tall>
        {openToken ? (
          <View>
            <Txt variant="small" tone="muted">
              {openToken.itemCount} items · {formatPaise(openToken.totalPaise)} · {openToken.paymentStatus === 'paid' ? 'Paid' : 'Payment due'}
            </Txt>
            <View style={{ marginTop: spacing.md, gap: spacing.sm }}>
              {openToken.items.map((item) => (
                <View key={item.id} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                  <Text style={{ fontFamily: font.semibold, fontSize: 13, color: colors.text, flex: 1 }}>
                    {item.name} × {item.qty}
                  </Text>
                  <Badge label={item.done ? 'Made' : 'Waiting'} tone={item.done ? 'success' : 'neutral'} size="sm" />
                </View>
              ))}
            </View>
            {openToken.notes ? (
              <Txt variant="small" tone="muted" style={{ marginTop: spacing.md }}>
                Note: {openToken.notes}
              </Txt>
            ) : null}
            <View style={{ gap: spacing.sm, marginTop: spacing.lg }}>
              <Button title="Print token" icon="print-outline" onPress={() => { setOpenToken(null); setReceiptFor(openToken.id); }} />
              <Button title="Close" variant="ghost" onPress={() => setOpenToken(null)} />
            </View>
          </View>
        ) : null}
      </Sheet>

      {receiptFor ? (
        <ReceiptSheet
          orderId={receiptFor}
          template="token"
          visible={!!receiptFor}
          autoPrint={false}
          onClose={() => setReceiptFor(null)}
        />
      ) : null}
    </Screen>
  );
}

/** One big tile, so the waiter reaches the main task in one tap. */
function WaiterAction({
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
        flex: 1,
        minHeight: 74,
        borderRadius: radius.lg,
        backgroundColor: accent ? colors.brand : colors.card,
        borderWidth: accent ? 0 : 1,
        borderColor: colors.border,
        padding: spacing.sm,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        opacity: pressed ? 0.85 : 1,
      })}
    >
      <Ionicons name={icon} size={22} color={accent ? '#202321' : colors.brandDark} />
      <Text
        style={{ fontFamily: font.semibold, fontSize: 11, color: accent ? '#202321' : colors.text, textAlign: 'center' }}
        numberOfLines={1}
      >
        {label}
      </Text>
    </Pressable>
  );
}
