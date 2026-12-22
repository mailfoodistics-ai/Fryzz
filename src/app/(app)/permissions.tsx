import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Redirect, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import { Badge, Button, Card, Chip, Header, Screen, SectionTitle, Txt } from '@/components/ui';
import { listUsers, managerPermissionState, setPermission, type UserRow } from '@/data/auth';
import { logAudit } from '@/data/audit';
import { MANAGER_PERMISSIONS, PERMISSION_LABELS, PERMISSIONS } from '@/lib/permissions';
import { useAuth } from '@/state/auth';
import { useTheme } from '@/theme/ThemeContext';
import { font, spacing } from '@/theme/tokens';

export default function PermissionsScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const actor = useAuth((state) => state.user);
  const isAdmin = actor?.role === 'admin';
  const users = useQuery({ queryKey: ['users'], queryFn: listUsers, enabled: isAdmin });
  const managers = (users.data ?? []).filter((user) => user.role === 'manager') as (Omit<UserRow, 'pin_hash' | 'pin_salt'>)[];
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [state, setState] = useState<Record<string, boolean>>({});
  const selected = selectedId ?? managers[0]?.id ?? null;

  const permissions = useQuery({ queryKey: ['managerPermissions', selected], queryFn: () => managerPermissionState(selected!), enabled: isAdmin && !!selected });

  useEffect(() => {
    if (permissions.data) setState(permissions.data);
  }, [permissions.data]);

  const toggle = async (key: string, value: boolean) => {
    if (!selected || !actor) return;
    setState((current) => ({ ...current, [key]: value }));
    await setPermission(selected, key, value);
    await logAudit({ businessId: actor.businessId, actor, action: 'permission.change', entityType: 'user', entityId: selected, details: { key, allowed: value } });
    await queryClient.invalidateQueries({ queryKey: ['managerPermissions', selected] });
  };

  if (actor?.role !== 'admin') return <Redirect href="/(app)/more" />;

  return (
    <Screen padded scroll>
      <Header title="Manager permissions" subtitle="Admins always have full access" onBack={() => router.back()} />

      {managers.length === 0 ? (
        <Card style={{ marginTop: spacing.lg }}>
          <Txt variant="bodyStrong">No manager account</Txt>
          <Txt variant="small" tone="muted" style={{ marginTop: 4 }}>
            Managers are created during setup. Only admin accounts exist on this device.
          </Txt>
        </Card>
      ) : (
        <>
          {managers.length > 1 ? (
            <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg }}>
              {managers.map((manager) => (
                <Chip key={manager.id} label={manager.name} active={selected === manager.id} onPress={() => setSelectedId(manager.id)} />
              ))}
            </View>
          ) : (
            <Txt variant="small" tone="muted" style={{ marginTop: spacing.lg }}>
              Account: {managers[0].name}
            </Txt>
          )}

          <Card style={{ marginTop: spacing.md }}>
            {MANAGER_PERMISSIONS.map((key) => (
              <View key={key} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8, gap: spacing.md }}>
                <Txt variant="small" style={{ flex: 1 }}>{PERMISSION_LABELS[key] ?? key}</Txt>
                <Switch value={state[key] ?? true} onValueChange={(value) => void toggle(key, value)} trackColor={{ true: colors.brand, false: colors.border }} />
              </View>
            ))}
          </Card>

          <Card style={{ marginTop: spacing.md }}>
            <Txt variant="smallStrong">Always restricted for managers</Txt>
            <Txt variant="small" tone="muted" style={{ marginTop: 4 }}>
              Financial reports, salaries, refunds, order cancellation, business settings and backups stay admin-only: {PERMISSIONS.REPORTS_FINANCIAL.replace('.', ' ')}, {PERMISSIONS.SALARY_VIEW.replace('.', ' ')}, {PERMISSIONS.REFUNDS_APPROVE.replace('.', ' ')}, {PERMISSIONS.ORDERS_CANCEL.replace('.', ' ')}.
            </Txt>
          </Card>
        </>
      )}
      <View style={{ height: spacing.xxl }} />
    </Screen>
  );
}
