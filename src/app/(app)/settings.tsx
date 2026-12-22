import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import { Badge, Card, Header, ListRow, Screen, SectionTitle, Txt } from '@/components/ui';
import { getBusiness, getGstSettings, getPrinterSettings, getSetting, getSyncSettings, getUpiSettings, saveGstSettings, setSetting, SETTING_KEYS } from '@/data/settings';
import { PERMISSIONS } from '@/lib/permissions';
import { useAuth } from '@/state/auth';
import { useSync } from '@/state/sync';
import { useTheme } from '@/theme/ThemeContext';
import { useThemeStore } from '@/state/theme';
import { font, spacing } from '@/theme/tokens';

export default function SettingsScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const can = useAuth((state) => state.can);
  const user = useAuth((state) => state.user);
  const setUser = useAuth((state) => state.setUser);
  const sync = useSync();
  const { dark, setDark } = useThemeStore();
  const [busy, setBusy] = useState(false);

  const business = useQuery({ queryKey: ['business'], queryFn: getBusiness });
  const gst = useQuery({ queryKey: ['gst'], queryFn: getGstSettings });
  const upi = useQuery({ queryKey: ['upi'], queryFn: getUpiSettings });
  const printer = useQuery({ queryKey: ['printer'], queryFn: getPrinterSettings });
  const syncSettings = useQuery({ queryKey: ['sync-settings'], queryFn: getSyncSettings });
  const immediate = useQuery({ queryKey: ['wf_immediate'], queryFn: () => getSetting('workflow_immediate_enabled', true) });
  const postpaid = useQuery({ queryKey: ['wf_postpaid'], queryFn: () => getSetting('workflow_postpaid_enabled', true) });

  const toggleWorkflow = async (key: 'workflow_immediate_enabled' | 'workflow_postpaid_enabled', value: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      await setSetting(key, value);
      await queryClient.invalidateQueries({ queryKey: [key === 'workflow_immediate_enabled' ? 'wf_immediate' : 'wf_postpaid'] });
    } finally {
      setBusy(false);
    }
  };

  const toggleTheme = async (value: boolean) => {
    setDark(value);
    await setSetting('theme', value ? 'dark' : 'light');
  };

  return (
    <Screen padded scroll>
      <Header title="Settings" subtitle="Business, tax, printing and sync" onBack={() => router.back()} />

      <Card tone="dark" style={{ marginTop: spacing.lg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: font.semibold, fontSize: 16, color: colors.text }}>{business.data?.name ?? 'Business'}</Text>
            <Text style={{ fontFamily: font.regular, fontSize: 12, color: colors.textSecondary }}>
              {business.data?.cart_name ?? 'Cart'} · {gst.data?.enabled ? 'GST enabled' : 'GST off'}
            </Text>
          </View>
          <Badge label={user?.role === 'admin' ? 'Admin' : 'Manager'} tone="brand" size="sm" />
        </View>
      </Card>

      <SectionTitle title="Business" />
      <Card padded={false}>
        <View style={{ paddingHorizontal: spacing.lg }}>
          <ListRow icon="storefront-outline" title="Business profile" subtitle="Name, logo, address, map location" onPress={() => router.push('/business')} />
          <ListRow icon="receipt-outline" title="GST and invoicing" subtitle={gst.data?.enabled ? `On · invoice prefix ${gst.data.invoice_prefix}` : 'Disabled'} onPress={() => router.push('/gst')} />
          <ListRow icon="qr-code-outline" title="UPI payments" subtitle={upi.data?.upiId ? `${upi.data.upiId}` : 'Not configured'} onPress={() => router.push('/business')} />
        </View>
      </Card>

      <SectionTitle title="Orders and printing" />
      <Card padded={false}>
        <View style={{ paddingHorizontal: spacing.lg }}>
          <ListRow icon="print-outline" title="Printer" subtitle={printer.data?.name ? `${printer.data.name} · ${printer.data.autoPaper === false ? `${printer.data.paperWidth} mm` : 'auto paper'}` : `${printer.data?.paperWidth ?? 58} mm · not paired`} onPress={() => router.push('/printer')} />
          <ListRow icon="document-text-outline" title="Receipt template" subtitle="Header, footer, QR and invoice fields" onPress={() => router.push('/receipt-settings')} />
        </View>
      </Card>

      <Card style={{ marginTop: spacing.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6 }}>
          <View style={{ flex: 1 }}>
            <Txt variant="smallStrong">Pay-first orders</Txt>
            <Txt variant="small" tone="muted">Full bill and payment at checkout</Txt>
          </View>
          <Switch value={immediate.data ?? true} onValueChange={(value) => void toggleWorkflow('workflow_immediate_enabled', value)} trackColor={{ true: colors.brand, false: colors.border }} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6 }}>
          <View style={{ flex: 1 }}>
            <Txt variant="smallStrong">Pay-at-end orders</Txt>
            <Txt variant="small" tone="muted">Open token, add items, close later</Txt>
          </View>
          <Switch value={postpaid.data ?? true} onValueChange={(value) => void toggleWorkflow('workflow_postpaid_enabled', value)} trackColor={{ true: colors.brand, false: colors.border }} />
        </View>
      </Card>

      <SectionTitle title="Team and devices" />
      <Card padded={false}>
        <View style={{ paddingHorizontal: spacing.lg }}>
          {user?.role === 'admin' ? <ListRow icon="shield-checkmark-outline" title="Manager permissions" subtitle="Change what managers can do" onPress={() => router.push('/permissions')} /> : null}
          <ListRow icon="phone-portrait-outline" title="Devices" subtitle="Phones connected to this business" onPress={() => router.push('/devices')} />
          <ListRow icon="cloud-upload-outline" title="Sync and server" subtitle={syncSettings.data?.baseUrl ? 'Server configured' : 'Not configured — local only'} onPress={() => router.push('/sync')} />
          <ListRow icon="save-outline" title="Backup and restore" subtitle="Full JSON backup" onPress={() => router.push('/backup')} />
          <ListRow icon="shield-outline" title="Audit history" subtitle="Every important action" onPress={() => router.push('/audit')} />
        </View>
      </Card>

      <SectionTitle title="Appearance" />
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Txt variant="smallStrong">Dark theme</Txt>
            <Txt variant="small" tone="muted">For low light and night carts</Txt>
          </View>
          <Switch value={dark} onValueChange={(value) => void toggleTheme(value)} trackColor={{ true: colors.brand, false: colors.border }} />
        </View>
      </Card>

      <View style={{ marginTop: spacing.xl, gap: spacing.sm }}>
        <Card>
          <Txt variant="small" tone="muted">
            FRYZ 1.0.0 · Local database on this device. Cloud sync is optional and runs in the background.
          </Txt>
          <Txt variant="small" tone="muted" style={{ marginTop: 4 }}>
            Pending sync: {sync.pending} · {sync.online ? 'online' : 'offline'}
            {sync.lastSyncAt ? ` · last sync ${new Date(sync.lastSyncAt).toLocaleTimeString()}` : ''}
          </Txt>
        </Card>
        {can(PERMISSIONS.SETTINGS_MANAGE) ? (
          <Pressable
            onPress={() => {
              setUser(null);
              router.replace('/login');
            }}
            accessibilityRole="button"
            style={{ paddingVertical: spacing.md, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 8 }}
          >
            <Ionicons name="log-out-outline" size={18} color={colors.error} />
            <Text style={{ fontFamily: font.semibold, fontSize: 14, color: colors.error }}>Sign out</Text>
          </Pressable>
        ) : null}
      </View>
      <View style={{ height: spacing.xxl }} />
    </Screen>
  );
}
