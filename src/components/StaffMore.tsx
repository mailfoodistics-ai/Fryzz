import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';
import { Badge, Button, Card, Header, ListRow, Screen, SectionTitle, Txt } from '@/components/ui';
import { clearSession, signOutCloud } from '@/data/auth';
import { getBusiness } from '@/data/settings';
import { roleLabel } from '@/lib/roles';
import { pendingCount } from '@/sync/queue';
import { useAuth } from '@/state/auth';
import { useSync } from '@/state/sync';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

/** The small More screen for the waiter and kitchen phones. */
export function StaffMore({
  title,
  hint,
  historyHref,
  updatesHref,
  printerHref,
}: {
  title: string;
  hint: string;
  historyHref: string;
  updatesHref: string;
  printerHref: string;
}) {
  const { colors } = useTheme();
  const router = useRouter();
  const user = useAuth((state) => state.user);
  const setUser = useAuth((state) => state.setUser);
  const sync = useSync();
  const business = useQuery({ queryKey: ['business'], queryFn: getBusiness });
  const pending = useQuery({ queryKey: ['pendingSync'], queryFn: pendingCount, refetchInterval: 6000 });

  const lastSync = sync.lastSyncAt ? new Date(sync.lastSyncAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'not yet';

  return (
    <Screen padded scroll>
      <Header title={title} subtitle={hint} />

      <Card tone="dark" style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ width: 46, height: 46, borderRadius: radius.pill, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center', marginRight: spacing.md }}>
          <Text style={{ fontFamily: font.bold, fontSize: 18, color: '#202321' }}>
            {(user?.name ?? '?').slice(0, 1).toUpperCase()}
          </Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ fontFamily: font.semibold, fontSize: 15, color: '#F7F4EC' }} numberOfLines={1}>
            {user?.name}
          </Text>
          <Text style={{ fontFamily: font.regular, fontSize: 12, color: '#B9BDB4' }}>
            {user ? roleLabel(user.role) : ''} · {business.data?.cart_name ?? business.data?.name ?? 'FRYZ'}
          </Text>
        </View>
        <Badge label={sync.online ? 'Online' : 'Offline'} tone={sync.online ? 'success' : 'warning'} size="sm" />
      </Card>

      <SectionTitle title="Shop" />
      <Card padded={false} style={{ paddingHorizontal: spacing.lg }}>
        <ListRow
          icon="time-outline"
          title="History"
          subtitle="Closed bills and reprint"
          onPress={() => router.push(historyHref as never)}
        />
        <ListRow
          icon="print-outline"
          title="Printer"
          subtitle="Connect a Bluetooth printer and test it"
          onPress={() => router.push(printerHref as never)}
        />
        <ListRow
          icon="cloud-download-outline"
          title="App updates"
          subtitle="Install a new version of FRYZ"
          onPress={() => router.push(updatesHref as never)}
        />
      </Card>

      <SectionTitle title="Cloud" />
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm }}>
          <Ionicons name="cloud-upload-outline" size={18} color={colors.textSecondary} />
          <Txt variant="small" style={{ flex: 1 }}>
            {pending.data ?? 0} records waiting · last sync {lastSync}
          </Txt>
        </View>
        <Txt variant="small" tone="muted">
          This phone keeps working without internet. It sends the new orders and reads the other phones when the
          connection comes back.
        </Txt>
        {sync.lastError ? (
          <Txt variant="small" tone="error" style={{ marginTop: spacing.sm }}>
            {sync.lastError}
          </Txt>
        ) : null}
        <Button
          title={sync.syncing ? 'Syncing…' : 'Sync now'}
          icon="refresh-outline"
          variant="outline"
          size="sm"
          style={{ marginTop: spacing.md }}
          loading={sync.syncing}
          disabled={sync.syncing}
          onPress={() => void sync.sync()}
        />
      </Card>

      <View style={{ marginTop: spacing.xl }}>
        <Button
          title="Sign out"
          icon="log-out-outline"
          variant="outline"
          onPress={() => {
            void signOutCloud();
            void clearSession();
            setUser(null);
            router.replace('/login');
          }}
        />
      </View>
    </Screen>
  );
}
