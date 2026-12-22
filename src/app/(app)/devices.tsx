import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Pressable, Text, View } from 'react-native';
import { Badge, Card, Header, Screen, SectionTitle, Txt } from '@/components/ui';
import { listDevices } from '@/data/auth';
import { getDeviceSlot } from '@/data/auth';
import { getSetting } from '@/data/settings';
import { prettyDateTime } from '@/lib/dates';
import { useTheme } from '@/theme/ThemeContext';
import { font, spacing } from '@/theme/tokens';

export default function DevicesScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const devices = useQuery({ queryKey: ['devices'], queryFn: listDevices });
  const slot = useQuery({ queryKey: ['deviceSlot'], queryFn: getDeviceSlot });
  const deviceId = useQuery({ queryKey: ['deviceId'], queryFn: () => getSetting<string | null>('device_id', null) });

  return (
    <Screen padded scroll>
      <Header title="Devices" subtitle="Phones connected to this business" onBack={() => router.back()} />

      <Card style={{ marginTop: spacing.lg }}>
        <Txt variant="small" tone="muted">THIS DEVICE</Txt>
        <Txt variant="bodyStrong" style={{ marginTop: 2 }}>Token block {slot.data ?? 0}</Txt>
        <Txt variant="small" tone="muted">
          Offline tokens use block {slot.data ?? 0}: numbers {(slot.data ?? 0) * 100 + 1}–{(slot.data ?? 0) * 100 + 100}. A second admin phone gets the next block, so token numbers never clash.
        </Txt>
        <Txt variant="small" tone="muted" style={{ marginTop: 4 }}>Device ID: {deviceId.data ?? '—'}</Txt>
      </Card>

      <SectionTitle title="Registered devices" action={<Txt variant="small" tone="muted">{devices.data?.length ?? 0}</Txt>} />
      <View style={{ gap: spacing.sm }}>
        {(devices.data ?? []).map((device) => (
          <Card key={device.id}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
              <View style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="phone-portrait-outline" size={18} color={colors.brandDark} />
              </View>
              <View style={{ flex: 1 }}>
                <Txt variant="bodyStrong">{device.name}</Txt>
                <Txt variant="small" tone="muted">
                  {device.platform ?? 'device'} · last sync {device.last_sync_at ? prettyDateTime(device.last_sync_at) : 'never'}
                </Txt>
              </View>
              {device.id === deviceId.data ? <Badge label="This phone" tone="brand" size="sm" /> : null}
            </View>
          </Card>
        ))}
      </View>

      <Card style={{ marginTop: spacing.lg }}>
        <Txt variant="smallStrong">Adding a second phone</Txt>
        <Txt variant="small" tone="muted" style={{ marginTop: 4 }}>
          Install FRYZ on the second phone, complete setup with the same business details, and connect both phones to the same sync server under Settings → Sync. Each phone keeps its own local database and uploads its sales in the background.
        </Txt>
      </Card>
      <View style={{ height: spacing.xxl }} />
    </Screen>
  );
}
