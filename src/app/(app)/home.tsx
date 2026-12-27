import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { FadeIn } from '@/components/motion';
import { Badge, Card, Screen, SectionTitle, Txt } from '@/components/ui';
import { activeOrders } from '@/data/orders';
import { getBusiness, getGstSettings } from '@/data/settings';
import { downloadAndInstallUpdate, formatBytes, prepareUpdateDownload } from '@/data/appUpdates';
import { useUpdateCheck } from '@/data/useUpdateCheck';
import { istDate, istTime, prettyDate } from '@/lib/dates';
import { formatPaise } from '@/lib/money';
import { formatToken } from '@/lib/token';
import { useAuth } from '@/state/auth';
import { useSync } from '@/state/sync';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

export default function HomeScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const user = useAuth((state) => state.user);
  const isAdmin = user?.role === 'admin';
  const syncState = useSync();
  const queryClient = useQueryClient();
  const [now, setNow] = useState(new Date());
  const [tokenSearch, setTokenSearch] = useState('');
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [updateProgress, setUpdateProgress] = useState(0);
  const [updateError, setUpdateError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const today = istDate();

  const business = useQuery({ queryKey: ['business'], queryFn: getBusiness });
  const gst = useQuery({ queryKey: ['gst'], queryFn: getGstSettings });
  const active = useQuery({ queryKey: ['activeOrders'], queryFn: activeOrders, enabled: !isAdmin });
  // Asked again every two minutes, so a new release shows while Home is open.
  const updateCheck = useUpdateCheck();

  // A newer release must open the popup again, even if an older one was closed.
  const latestRelease = updateCheck.data?.latest.version ?? null;
  useEffect(() => {
    if (latestRelease) setUpdateDismissed(false);
  }, [latestRelease]);

  // Find the direct download link as soon as an update is known, so the file
  // starts at once when the user taps Update now.
  useEffect(() => {
    const url = updateCheck.data?.latest.apkUrl;
    if (url && updateCheck.data?.hasUpdate) void prepareUpdateDownload(url);
  }, [updateCheck.data?.hasUpdate, updateCheck.data?.latest.apkUrl]);

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['activeOrders'] });
    await queryClient.invalidateQueries({ queryKey: ['endedOrders'] });
    await syncState.refresh();
  };

  const installUpdate = async () => {
    const latest = updateCheck.data?.latest;
    if (!latest || updating) return;
    setUpdating(true);
    setUpdateError(null);
    setUpdateProgress(0);
    try {
      await downloadAndInstallUpdate(latest.apkUrl, (next) => setUpdateProgress(next.percent));
    } catch (e) {
      setUpdateError(e instanceof Error ? e.message : 'The download failed. Try again.');
    } finally {
      setUpdating(false);
    }
  };

  const hour = now.getUTCHours() + 5.5;
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';

  // The owner phone is about the business: reports, staff, menu and stock.
  // Billing and the kitchen queue stay on the manager phone.
  const quickActions: { label: string; icon: React.ComponentProps<typeof Ionicons>['name']; onPress: () => void; accent?: boolean }[] = isAdmin
    ? [
        { label: 'Business', icon: 'grid-outline' as const, onPress: () => router.push('/dashboard'), accent: true },
        { label: 'Reports', icon: 'bar-chart-outline' as const, onPress: () => router.push('/reports') },
        { label: 'Staff', icon: 'key-outline' as const, onPress: () => router.push('/staff') },
        { label: 'Menu', icon: 'fast-food-outline' as const, onPress: () => router.push('/menu') },
        { label: 'Ended bills', icon: 'receipt-outline' as const, onPress: () => router.push('/orders') },
        { label: 'Expenses', icon: 'wallet-outline' as const, onPress: () => router.push('/expenses') },
      ]
    : [
        { label: 'New Bill', icon: 'add-circle' as const, onPress: () => router.push('/billing'), accent: true },
        { label: 'Kitchen', icon: 'flame-outline' as const, onPress: () => router.push('/kitchen') },
        { label: 'Ended bills', icon: 'receipt-outline' as const, onPress: () => router.push('/orders') },
        { label: 'History', icon: 'time-outline' as const, onPress: () => router.push('/history') },
        { label: 'Add Expense', icon: 'wallet-outline' as const, onPress: () => router.push('/expenses') },
        { label: 'Add Stock', icon: 'cube-outline' as const, onPress: () => router.push('/purchases') },
      ];

  const awaiting = (active.data ?? []).filter((order) => order.payment_status !== 'paid');
  const query = tokenSearch.replace(/\D/g, '');
  const visibleAwaiting = query ? awaiting.filter((order) => String(order.token_no).includes(String(Number(query)))) : awaiting;
  const totalDue = awaiting.reduce((sum, order) => sum + Math.max(0, order.total_paise - order.paid_paise + order.refunded_paise), 0);

  return (
    <Screen padded={false}>
      <ScrollView
        contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xxxl }}
        refreshControl={<RefreshControl refreshing={active.isFetching} onRefresh={() => void refresh()} tintColor={colors.brand} />}
        showsVerticalScrollIndicator={false}
      >
        <HomeHero
          cartName={business.data?.cart_name ?? business.data?.name ?? 'FRYZ Cart'}
          greeting={greeting}
          firstName={user?.name?.split(' ')[0] ?? ''}
          roleLabel={isAdmin ? 'Owner' : 'Manager'}
          dateLabel={prettyDate(today)}
          timeLabel={istTime(now)}
          online={syncState.online}
          pending={syncState.pending}
          failed={syncState.failed}
          syncing={syncState.syncing}
          onSync={() => router.push('/sync')}
        />

        <FadeIn delay={70}>
          <SectionTitle title="Quick actions" action={<Txt variant="small" tone="muted">Start work in one tap</Txt>} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
            {quickActions.map((action) => (
              <Pressable
                key={action.label}
                onPress={action.onPress}
                accessibilityRole="button"
                accessibilityLabel={action.label}
                style={({ pressed }) => ({
                  flexBasis: '31%',
                  flexGrow: 1,
                  minHeight: 86,
                  backgroundColor: action.accent ? colors.brand : colors.card,
                  borderRadius: radius.lg,
                  borderWidth: action.accent ? 0 : 1,
                  borderColor: colors.border,
                  padding: spacing.md,
                  justifyContent: 'space-between',
                  opacity: pressed ? 0.82 : 1,
                })}
              >
                <Ionicons name={action.icon} size={22} color={action.accent ? '#202321' : colors.brandDark} />
                <Text style={{ fontFamily: font.semibold, fontSize: 12, color: action.accent ? '#202321' : colors.text }} numberOfLines={1}>
                  {action.label}
                </Text>
              </Pressable>
            ))}
          </View>


          {isAdmin ? null : (
          <>
          <SectionTitle
            title="Payments awaiting"
            action={
              awaiting.length ? (
                <Txt variant="smallStrong" tone="warning">{formatPaise(totalDue)} due</Txt>
              ) : (
                <Txt variant="small" tone="muted">All clear</Txt>
              )
            }
          />
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.sm,
              backgroundColor: colors.card,
              borderRadius: radius.md,
              borderWidth: 1,
              borderColor: colors.border,
              paddingHorizontal: spacing.md,
              height: 46,
              marginBottom: spacing.sm,
            }}
          >
            <Ionicons name="search" size={17} color={colors.textSecondary} />
            <TextInput
              value={tokenSearch}
              onChangeText={setTokenSearch}
              placeholder="Search token number"
              placeholderTextColor={colors.textSecondary}
              keyboardType="number-pad"
              returnKeyType="search"
              accessibilityLabel="Search token number"
              style={{ flex: 1, fontFamily: font.medium, fontSize: 14, color: colors.text, paddingVertical: 0 }}
            />
            {tokenSearch ? (
              <Pressable onPress={() => setTokenSearch('')} accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={8}>
                <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
              </Pressable>
            ) : null}
          </View>
          <Card padded={false}>
            {visibleAwaiting.map((order) => (
              <Pressable
                key={order.id}
                onPress={() => router.push(`/(app)/order/${order.id}`)}
                accessibilityRole="button"
                accessibilityLabel={`Collect payment for token ${formatToken(order.token_no)}`}
                style={({ pressed }) => ({
                  flexDirection: 'row',
                  alignItems: 'center',
                  paddingVertical: spacing.md,
                  paddingHorizontal: spacing.lg,
                  gap: spacing.md,
                  borderBottomWidth: 1,
                  borderBottomColor: colors.border,
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontFamily: font.bold, fontSize: 16, color: colors.text }}>{formatToken(order.token_no)}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Txt variant="bodyStrong">Token {formatToken(order.token_no)}</Txt>
                  <Txt variant="small" tone="muted">{formatPaise(order.total_paise)} bill</Txt>
                </View>
                <Badge label={formatPaise(Math.max(0, order.total_paise - order.paid_paise + order.refunded_paise))} tone="warning" />
                <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
              </Pressable>
            ))}
            {!awaiting.length ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.lg }}>
                <Ionicons name="checkmark-circle-outline" size={18} color={colors.success} />
                <Txt variant="small" tone="muted" style={{ flex: 1 }}>Nothing to collect. Paid bills are in History.</Txt>
              </View>
            ) : null}
            {awaiting.length > 0 && !visibleAwaiting.length ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.lg }}>
                <Ionicons name="search-outline" size={18} color={colors.textSecondary} />
                <Txt variant="small" tone="muted" style={{ flex: 1 }}>No awaiting token with number {tokenSearch}.</Txt>
              </View>
            ) : null}
          </Card>
          </>
          )}
          {isAdmin ? (
            <>
              <SectionTitle title="Business at a glance" />
              <Card>
                <Txt variant="small" tone="muted">
                  Open tokens and payments stay on the manager, waiter and kitchen phones. This phone shows the
                  finished bills, the reports and the staff.
                </Txt>
                <Pressable
                  onPress={() => router.push('/dashboard')}
                  accessibilityRole="button"
                  style={({ pressed }) => ({
                    marginTop: spacing.md,
                    backgroundColor: colors.brand,
                    borderRadius: radius.md,
                    minHeight: 46,
                    alignItems: 'center',
                    justifyContent: 'center',
                    opacity: pressed ? 0.85 : 1,
                  })}
                >
                  <Text style={{ fontFamily: font.semibold, fontSize: 14, color: '#202321' }}>Open business dashboard</Text>
                </Pressable>
              </Card>
            </>
          ) : null}

          <View style={{ height: spacing.xl }} />
          <Txt variant="small" tone="muted" align="center">
            {gst.data?.enabled ? `GST invoices enabled${gst.data.gstin ? ` · ${gst.data.gstin}` : ''}` : 'GST disabled'} · {syncState.lastSyncAt ? `Last sync ${istTime(new Date(syncState.lastSyncAt))}` : 'Not synced yet'}
          </Txt>
        </FadeIn>
      </ScrollView>

      <Modal
        visible={!!updateCheck.data?.hasUpdate && !updateDismissed}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => (updating ? undefined : setUpdateDismissed(true))}
      >
        <View style={{ flex: 1, backgroundColor: 'rgba(20,22,20,0.5)', justifyContent: 'center', padding: spacing.lg }}>
          <View style={{ backgroundColor: colors.card, borderRadius: radius.xl, padding: spacing.lg }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
              <View style={{ width: 42, height: 42, borderRadius: 13, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="cloud-download-outline" size={22} color="#202321" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontFamily: font.bold, fontSize: 17, color: colors.text }}>New version ready</Text>
                <Text style={{ fontFamily: font.medium, fontSize: 12, color: colors.textSecondary }}>
                  v{updateCheck.data?.latest.version}
                  {updateCheck.data?.latest.sizeBytes ? ` · ${formatBytes(updateCheck.data.latest.sizeBytes)}` : ''}
                </Text>
              </View>
            </View>

            <Text style={{ fontFamily: font.regular, fontSize: 13, color: colors.textSecondary, marginTop: spacing.md }}>
              {updateCheck.data?.latest.notes || 'A new version of FRYZ is ready. It downloads inside the app, then Android asks you to install.'}
            </Text>
            <Text style={{ fontFamily: font.regular, fontSize: 12, color: colors.textSecondary, marginTop: spacing.sm }}>
              Your local data stays safe.
            </Text>

            {updating ? (
              <View style={{ marginTop: spacing.md }}>
                <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.bgSecondary, overflow: 'hidden' }}>
                  <View style={{ height: 8, width: `${updateProgress}%`, backgroundColor: colors.brand }} />
                </View>
                <Text style={{ fontFamily: font.medium, fontSize: 12, color: colors.textSecondary, marginTop: 6 }}>
                  {updateProgress > 0 ? `Downloading… ${updateProgress}%` : 'Starting the download…'}
                </Text>
              </View>
            ) : null}

            {updateError ? (
              <Text style={{ fontFamily: font.regular, fontSize: 12, color: colors.error, marginTop: spacing.sm }}>{updateError}</Text>
            ) : null}

            <View style={{ gap: spacing.sm, marginTop: spacing.lg }}>
              <Pressable
                onPress={() => void installUpdate()}
                disabled={updating}
                accessibilityRole="button"
                accessibilityLabel="Download and install update"
                style={({ pressed }) => ({
                  minHeight: 50,
                  borderRadius: radius.md,
                  backgroundColor: colors.brand,
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexDirection: 'row',
                  gap: 8,
                  opacity: updating ? 0.7 : pressed ? 0.85 : 1,
                })}
              >
                <Ionicons name="download-outline" size={18} color="#202321" />
                <Text style={{ fontFamily: font.semibold, fontSize: 14, color: '#202321' }}>
                  {updating ? (updateProgress > 0 ? `Downloading… ${updateProgress}%` : 'Starting…') : 'Update now'}
                </Text>
              </Pressable>
              <Pressable
                onPress={() => setUpdateDismissed(true)}
                disabled={updating}
                accessibilityRole="button"
                accessibilityLabel="Later"
                style={{ minHeight: 44, alignItems: 'center', justifyContent: 'center', opacity: updating ? 0.4 : 1 }}
              >
                <Text style={{ fontFamily: font.semibold, fontSize: 14, color: colors.textSecondary }}>Later</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

function HomeHero({
  cartName,
  greeting,
  firstName,
  roleLabel,
  dateLabel,
  timeLabel,
  online,
  pending,
  failed,
  syncing,
  onSync,
}: {
  cartName: string;
  greeting: string;
  firstName: string;
  roleLabel: string;
  dateLabel: string;
  timeLabel: string;
  online: boolean;
  pending: number;
  failed: number;
  syncing: boolean;
  onSync: () => void;
}) {
  const { colors } = useTheme();
  const ink = '#F7F4EC';
  const soft = '#B9BDB4';
  const pills: { label: string; tint: string }[] = [
    { label: online ? 'Online' : 'Offline', tint: online ? '#5FC79A' : '#E0A64A' },
  ];
  if (pending > 0) pills.push({ label: `${pending} to sync`, tint: '#B9BDB4' });
  if (failed > 0) pills.push({ label: `${failed} need retry`, tint: '#E58C8C' });

  return (
    <FadeIn>
      <LinearGradient
        colors={['#1F231F', '#2C312B']}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ borderRadius: radius.xl, padding: spacing.lg, overflow: 'hidden' }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="fast-food" size={22} color="#202321" />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontFamily: font.bold, fontSize: 17, color: ink }} numberOfLines={1}>
              {cartName}
            </Text>
            <Text style={{ fontFamily: font.medium, fontSize: 11, color: soft, marginTop: 2 }} numberOfLines={1}>
              {dateLabel} · {timeLabel}
            </Text>
          </View>
          <Pressable
            onPress={onSync}
            accessibilityRole="button"
            accessibilityLabel="Sync status"
            style={({ pressed }) => ({
              width: 42,
              height: 42,
              borderRadius: radius.pill,
              backgroundColor: 'rgba(255,255,255,0.09)',
              alignItems: 'center',
              justifyContent: 'center',
              opacity: pressed ? 0.7 : 1,
            })}
          >
            {syncing ? (
              <ActivityIndicator size="small" color={colors.brand} />
            ) : (
              <Ionicons
                name={online ? 'cloud-done-outline' : 'cloud-offline-outline'}
                size={20}
                color={failed > 0 ? '#E58C8C' : online ? '#5FC79A' : '#E0A64A'}
              />
            )}
          </Pressable>
        </View>

        <Text style={{ fontFamily: font.bold, fontSize: 24, lineHeight: 30, color: ink, marginTop: spacing.lg, letterSpacing: -0.4 }} numberOfLines={1}>
          {greeting}{firstName ? `, ${firstName}` : ''}
        </Text>
        <Text style={{ fontFamily: font.regular, fontSize: 13, color: soft, marginTop: 2 }}>
          {roleLabel} · here is your cart today
        </Text>

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md }}>
          {pills.map((pill) => (
            <View
              key={pill.label}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 6,
                backgroundColor: 'rgba(255,255,255,0.08)',
                paddingHorizontal: 10,
                paddingVertical: 4,
                borderRadius: radius.pill,
              }}
            >
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: pill.tint }} />
              <Text style={{ fontFamily: font.semibold, fontSize: 11, color: ink }}>{pill.label}</Text>
            </View>
          ))}
        </View>
      </LinearGradient>
    </FadeIn>
  );
}
