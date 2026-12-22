import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { Badge, Card, Header, Screen, SectionTitle, Txt } from '@/components/ui';
import { listAudit } from '@/data/audit';
import { prettyDateTime } from '@/lib/dates';
import { useTheme } from '@/theme/ThemeContext';
import { font, spacing } from '@/theme/tokens';

export default function AuditScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const audit = useQuery({ queryKey: ['audit'], queryFn: () => listAudit(150) });

  return (
    <Screen padded scroll>
      <Header title="Audit history" subtitle="Important actions on this device" onBack={() => router.back()} />

      <SectionTitle title="Latest actions" action={<Txt variant="small" tone="muted">{audit.data?.length ?? 0}</Txt>} />
      <Card padded={false}>
        <View style={{ paddingHorizontal: spacing.lg }}>
          {(audit.data ?? []).map((entry) => (
            <View key={entry.id} style={{ paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: colors.border }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm }}>
                <Txt variant="smallStrong">{entry.action.replace(/\./g, ' ')}</Txt>
                <Txt variant="small" tone="muted">{prettyDateTime(entry.created_at)}</Txt>
              </View>
              <Txt variant="small" tone="muted">
                {entry.actor_name ?? 'System'}
                {entry.entity_type ? ` · ${entry.entity_type}` : ''}
                {entry.details_json ? ` · ${entry.details_json}` : ''}
              </Txt>
            </View>
          ))}
          {!audit.data?.length ? <Txt variant="small" tone="muted" style={{ paddingVertical: spacing.md }}>No audit entries yet.</Txt> : null}
        </View>
      </Card>
      <View style={{ height: spacing.xxl }} />
    </Screen>
  );
}
