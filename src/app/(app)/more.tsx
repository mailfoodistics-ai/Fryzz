import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { Pressable, Switch, Text, View } from 'react-native';
import { useEffect, useState } from 'react';
import { Badge, Button, Card, Field, Header, ListRow, Screen, SectionTitle, Txt } from '@/components/ui';
import { FadeIn } from '@/components/motion';
import { clearSession, signOutCloud } from '@/data/auth';
import { getBusiness, getUpiSettings, setSetting, SETTING_KEYS } from '@/data/settings';
import { pendingCount } from '@/sync/queue';
import { PERMISSIONS } from '@/lib/permissions';
import { useAuth } from '@/state/auth';
import { useSync } from '@/state/sync';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

type Item = { title: string; subtitle: string; icon: React.ComponentProps<typeof Ionicons>['name']; path: string; permission?: string; adminOnly?: boolean };

export default function MoreScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const user = useAuth((state) => state.user);
  const can = useAuth((state) => state.can);
  const signOut = useAuth((state) => state.setUser);
  const sync = useSync();
  const business = useQuery({ queryKey: ['business'], queryFn: getBusiness });
  const pending = useQuery({ queryKey: ['pendingSync'], queryFn: pendingCount });
  const queryClient = useQueryClient();
  const upi = useQuery({ queryKey: ['upi'], queryFn: getUpiSettings });
  const [formUpiId, setFormUpiId] = useState('');
  const [formMerchant, setFormMerchant] = useState('');
  const [formEnabled, setFormEnabled] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [upiSaving, setUpiSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [upiInitialised, setUpiInitialised] = useState(false);

  useEffect(() => {
    if (upi.data && !upiInitialised) {
      setFormUpiId(upi.data.upiId);
      setFormMerchant(upi.data.merchantName);
      setFormEnabled(upi.data.upiId ? true : (upi.data.enabled ?? true));
      setUpiInitialised(true);
    }
  }, [upi.data, upiInitialised]);

  const resetForm = () => {
    setEditingId(null);
    setFormOpen(false);
    setFormUpiId('');
    setFormMerchant('');
    setFormEnabled(true);
    setSavedMsg('');
  };

  const startEdit = (acc: { id: string; upiId: string; merchantName: string; enabled: boolean }) => {
    setEditingId(acc.id);
    setFormOpen(true);
    setFormUpiId(acc.upiId);
    setFormMerchant(acc.merchantName);
    setFormEnabled(acc.enabled);
    setSavedMsg('');
  };

  const saveAccounts = async (accounts: any[], selectedId: string | null) => {
    const sel = accounts.find((a) => a.id === selectedId) ?? accounts.find((a) => a.enabled) ?? accounts[0];
    await setSetting(SETTING_KEYS.UPI, {
      accounts,
      selectedId,
      upiId: sel?.upiId ?? '',
      merchantName: sel?.merchantName ?? '',
      enabled: !!sel?.enabled,
    });
    await queryClient.invalidateQueries({ queryKey: ['upi'] });
  };

  const handleSaveForm = async () => {
    if (upiSaving) return;
    const trimmed = formUpiId.trim();
    if (!trimmed) return;
    setUpiSaving(true);
    setSavedMsg('');
    try {
      const accounts = [...(upi.data?.accounts ?? [])];
      const id = editingId && editingId !== 'new' ? editingId : `upi_${Date.now()}`;
      const entry = { id, upiId: trimmed, merchantName: formMerchant.trim() || business.data?.name || 'FRYZ', enabled: formEnabled };
      const idx = accounts.findIndex((a) => a.id === id);
      if (idx >= 0) accounts[idx] = entry; else accounts.push(entry);
      const selectedId = upi.data?.selectedId ?? (accounts.length ? accounts[0].id : null);
      // Default on: if a UPI ID exists, enable by default.
      if (accounts.length && !accounts.some((a) => a.enabled)) {
        accounts[0].enabled = true;
      }
      await saveAccounts(accounts, selectedId);
      resetForm();
      setSavedMsg(editingId ? 'UPI ID updated.' : 'UPI ID added.');
    } finally {
      setUpiSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (upiSaving) return;
    setUpiSaving(true);
    try {
      const accounts = (upi.data?.accounts ?? []).filter((a: any) => a.id !== id);
      let selectedId = upi.data?.selectedId;
      if (selectedId === id) selectedId = accounts.length ? accounts[0].id : null;
      await saveAccounts(accounts, selectedId ?? null);
      setSavedMsg('Deleted');
    } finally {
      setUpiSaving(false);
    }
  };

  const handleSelect = async (id: string) => {
    if (upiSaving) return;
    setUpiSaving(true);
    try {
      const accounts = upi.data?.accounts ?? [];
      await saveAccounts(accounts, id);
    } finally {
      setUpiSaving(false);
    }
  };

  const sections: { title: string; items: Item[] }[] = [
    {
      title: 'Menu',
      items: [
        { title: 'Menu items', subtitle: 'Items, prices and photos', icon: 'fast-food-outline', path: '/menu', permission: PERMISSIONS.MENU_MANAGE },
        { title: 'Recipes', subtitle: 'Item recipes and stock use', icon: 'book-outline', path: '/recipes', permission: PERMISSIONS.RECIPES_MANAGE },
      ],
    },
    {
      title: 'Orders & stock',
      items: [
        { title: 'History', subtitle: 'Finished orders and reprints', icon: 'time-outline', path: '/history' },
        { title: 'Inventory', subtitle: 'Stock and ledger', icon: 'cube-outline', path: '/inventory', permission: PERMISSIONS.INVENTORY_VIEW },
        { title: 'Purchases', subtitle: 'Stock bought from suppliers', icon: 'cart-outline', path: '/purchases', permission: PERMISSIONS.PURCHASES_CREATE },
        { title: 'Expenses', subtitle: 'Daily spending', icon: 'wallet-outline', path: '/expenses', permission: PERMISSIONS.EXPENSES_CREATE },
        { title: 'Suppliers', subtitle: 'Supplier list and dues', icon: 'business-outline', path: '/suppliers', permission: PERMISSIONS.SUPPLIERS_MANAGE },
      ],
    },
    {
      title: 'People',
      items: [
        { title: 'Employees', subtitle: 'Staff, salary and attendance', icon: 'people-outline', path: '/employees', permission: PERMISSIONS.EMPLOYEES_MANAGE },
        { title: 'Customers', subtitle: 'Repeat customers and spend', icon: 'person-outline', path: '/customers', permission: PERMISSIONS.CUSTOMERS_VIEW },
        { title: 'Staff', subtitle: 'Managers, waiters and kitchen logins', icon: 'key-outline', path: '/staff', adminOnly: true },
      ],
    },
    {
      title: 'Reports',
      items: [
        { title: 'Dashboard', subtitle: 'Sales, profit and trend', icon: 'grid-outline', path: '/dashboard' },
        { title: 'Analytics', subtitle: 'Top items, hours and growth', icon: 'bar-chart-outline', path: '/analytics', permission: PERMISSIONS.REPORTS_FINANCIAL },
      ],
    },
    {
      title: 'System',
      items: [
        { title: 'Settings', subtitle: 'Business, GST, printer, receipt', icon: 'settings-outline', path: '/settings' },
        { title: 'Sync status', subtitle: `${sync.pending} records waiting`, icon: 'cloud-upload-outline', path: '/sync' },
        { title: 'App updates', subtitle: 'Install a new version of FRYZ', icon: 'cloud-download-outline', path: '/updates' },
        { title: 'Audit history', subtitle: 'Who changed what', icon: 'shield-checkmark-outline', path: '/audit', permission: PERMISSIONS.AUDIT_VIEW },
        { title: 'Backup & restore', subtitle: 'Full business export', icon: 'save-outline', path: '/backup', permission: PERMISSIONS.BACKUP_RESTORE },
      ],
    },
  ];

  return (
    <Screen padded scroll>
      <Header title="More" subtitle="Stock, money, people and settings" />

      <FadeIn>
        <Card tone="dark" style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ width: 46, height: 46, borderRadius: radius.pill, backgroundColor: colors.brand, alignItems: 'center', justifyContent: 'center', marginRight: spacing.md }}>
            <Text style={{ fontFamily: font.bold, fontSize: 18, color: '#202321' }}>{user?.name.slice(0, 1).toUpperCase()}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ fontFamily: font.semibold, fontSize: 15, color: '#F7F4EC' }} numberOfLines={1}>{user?.name}</Text>
            <Text style={{ fontFamily: font.regular, fontSize: 12, color: '#B9BDB4' }}>
              {user?.role === 'admin' ? 'Owner · full access' : 'Manager · cart operations'}
            </Text>
            <Text style={{ fontFamily: font.medium, fontSize: 11, color: '#8C9189', marginTop: 2 }} numberOfLines={1}>
              {business.data?.cart_name ?? business.data?.name ?? 'No cart yet'}
            </Text>
          </View>
          <Badge label={business.data?.cart_name ? 'Active' : 'Setup'} tone="brand" size="sm" />
        </Card>
      </FadeIn>

      <SectionTitle title="Payments" />
      <Card>
        <Txt variant="small" tone="muted" style={{ marginBottom: spacing.md }}>
          Save one or more UPI IDs. Customers scan the QR and you confirm payment manually.
        </Txt>

        {(upi.data?.accounts ?? []).length > 0 ? (
          <View style={{ gap: spacing.sm, marginBottom: spacing.md }}>
            {(upi.data?.accounts ?? []).map((acc: any) => (
              <View key={acc.id} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs }}>
                <Pressable onPress={() => handleSelect(acc.id)} accessibilityRole="button" hitSlop={6}>
                  <Ionicons name={upi.data?.selectedId === acc.id ? 'radio-button-on' : 'radio-button-off'} size={20} color={upi.data?.selectedId === acc.id ? colors.brandDark : colors.textSecondary} />
                </Pressable>
                <View style={{ flex: 1 }}>
                  <Txt variant="smallStrong">{acc.upiId}</Txt>
                  <Txt variant="small" tone="muted">{acc.merchantName}{acc.enabled ? ' · enabled' : ' · disabled'}</Txt>
                </View>
                <Pressable onPress={() => startEdit(acc)} accessibilityRole="button" hitSlop={6} style={{ padding: 6 }}>
                  <Ionicons name="pencil-outline" size={18} color={colors.textSecondary} />
                </Pressable>
                <Pressable onPress={() => handleDelete(acc.id)} accessibilityRole="button" hitSlop={6} style={{ padding: 6 }}>
                  <Ionicons name="trash-outline" size={18} color={colors.error} />
                </Pressable>
              </View>
            ))}
            <Txt variant="small" tone="muted">Tap the circle to choose which UPI ID the QR uses.</Txt>
          </View>
        ) : (
          <Txt variant="small" tone="muted" style={{ marginBottom: spacing.md }}>No UPI IDs saved yet.</Txt>
        )}

        {formOpen || editingId ? (
          <>
            <Txt variant="smallStrong" style={{ marginBottom: spacing.sm }}>
              {editingId ? 'Edit UPI ID' : 'Add new UPI ID'}
            </Txt>
            <Field label="UPI ID" value={formUpiId} onChangeText={setFormUpiId} autoCapitalize="none" placeholder="cart@upi" />
            <Field label="Merchant name" value={formMerchant} onChangeText={setFormMerchant} placeholder="FRYZ" />
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.md }}>
              <Txt variant="small">Enable this UPI ID</Txt>
              <Switch value={formEnabled} onValueChange={setFormEnabled} trackColor={{ true: colors.brand, false: colors.border }} />
            </View>
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <Button title={upiSaving ? 'Saving…' : (editingId ? 'Update' : 'Add UPI')} onPress={handleSaveForm} loading={upiSaving} disabled={upiSaving || !formUpiId.trim()} style={{ flex: 1 }} />
              <Button title="Cancel" variant="outline" onPress={resetForm} style={{ flex: 1 }} />
            </View>
          </>
        ) : (
          <Button
            title="Add UPI ID"
            icon="add"
            variant="outline"
            onPress={() => {
              resetForm();
              setFormOpen(true);
            }}
          />
        )}
        {savedMsg ? (
          <Txt variant="small" tone="success" style={{ marginTop: spacing.sm }}>{savedMsg}</Txt>
        ) : null}
      </Card>

      {sections.map((section) => {
        const items = section.items.filter((item) => (!item.adminOnly || user?.role === 'admin') && (!item.permission || can(item.permission)));
        if (!items.length) return null;
        return (
          <FadeIn key={section.title} delay={Math.min(320, sections.indexOf(section) * 45)}>
            <SectionTitle title={section.title} />
            <Card padded={false}>
              <View style={{ paddingHorizontal: spacing.lg }}>
                {items.map((item) => (
                  <ListRow
                    key={item.path}
                    icon={item.icon}
                    title={item.title}
                    subtitle={item.path === '/sync' ? `${sync.pending} records waiting · ${sync.online ? 'online' : 'offline'}` : item.subtitle}
                    value={item.path === '/sync' && (pending.data ?? 0) > 0 ? String(pending.data) : undefined}
                    onPress={() => router.push(item.path as never)}
                  />
                ))}
              </View>
            </Card>
          </FadeIn>
        );
      })}

      <Pressable
        onPress={() => {
          void signOutCloud();
          void clearSession();
          signOut(null);
          router.replace('/login');
        }}
        accessibilityRole="button"
        style={({ pressed }) => ({
          marginTop: spacing.xl,
          backgroundColor: colors.card,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: colors.border,
          paddingVertical: spacing.md,
          alignItems: 'center',
          flexDirection: 'row',
          justifyContent: 'center',
          gap: 8,
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <Ionicons name="log-out-outline" size={18} color={colors.error} />
        <Text style={{ fontFamily: font.semibold, fontSize: 14, color: colors.error }}>Sign out</Text>
      </Pressable>

    </Screen>
  );
}
