import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { Badge, Button, Card, Chip, Header, Screen, SectionTitle, Txt } from '@/components/ui';
import { getBusiness } from '@/data/settings';
import { buildReport, defaultReportRange, reportToCsv, reportToHtml, REPORTS, type ReportKey } from '@/data/reports';
import { addDays, istDate } from '@/lib/dates';
import { sharePdf, shareTextFile } from '@/lib/exports';
import { PERMISSIONS } from '@/lib/permissions';
import { useAuth } from '@/state/auth';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

const PRESETS = [
  { label: '7 days', from: () => addDays(istDate(), -6), to: () => istDate() },
  { label: '30 days', from: () => addDays(istDate(), -29), to: () => istDate() },
  { label: 'This month', from: () => `${istDate().slice(0, 7)}-01`, to: () => istDate() },
];

export default function ReportsScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const can = useAuth((state) => state.can);
  const [key, setKey] = useState<ReportKey>('sales');
  const [range, setRange] = useState(defaultReportRange());
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const report = useQuery({ queryKey: ['report', key, range.from, range.to], queryFn: () => buildReport(key, range.from, range.to) });
  const business = useQuery({ queryKey: ['business'], queryFn: getBusiness });

  const allowed = REPORTS.filter((item) => !item.financial || can(PERMISSIONS.REPORTS_FINANCIAL));

  const exportCsv = async () => {
    if (!report.data || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await shareTextFile(`${key}-${range.from}-to-${range.to}.csv`, reportToCsv(report.data));
      setMessage('CSV ready.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Export failed.');
    } finally {
      setBusy(false);
    }
  };

  const exportPdf = async () => {
    if (!report.data || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      await sharePdf(`${key}-${range.from}-to-${range.to}.pdf`, reportToHtml(report.data, business.data?.name ?? 'FRYZ'));
      setMessage('PDF ready.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Export failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen padded scroll>
      <Header title="Reports" subtitle="From real records. Export to CSV or PDF." onBack={() => router.back()} />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm, paddingVertical: spacing.lg }}>
        {allowed.map((item) => (
          <Chip key={item.key} label={item.name.replace(' report', '')} active={key === item.key} onPress={() => setKey(item.key)} />
        ))}
      </ScrollView>

      <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md }}>
        {PRESETS.map((preset) => (
          <Chip
            key={preset.label}
            label={preset.label}
            active={range.from === preset.from() && range.to === preset.to()}
            onPress={() => setRange({ from: preset.from(), to: preset.to() })}
          />
        ))}
      </View>

      <Card>
        <Txt variant="small" tone="muted">Report period</Txt>
        <Txt variant="bodyStrong">{range.from} → {range.to}</Txt>
        <Txt variant="small" tone="muted" style={{ marginTop: 2 }}>{REPORTS.find((row) => row.key === key)?.description}</Txt>
      </Card>

      <SectionTitle title="Preview" action={report.isFetching ? <ActivityIndicator color={colors.brand} size="small" /> : null} />
      {report.data ? (
        <Card padded={false}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ minWidth: '100%', paddingHorizontal: spacing.lg }}>
              <View style={{ flexDirection: 'row', paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.borderStrong }}>
                {report.data.columns.map((column) => (
                  <Text key={column} style={{ width: Math.max(100, column.length * 9), fontFamily: font.semibold, fontSize: 11, color: colors.textSecondary }}>
                    {column.toUpperCase()}
                  </Text>
                ))}
              </View>
              {report.data.rows.slice(0, 40).map((row, index) => (
                <View key={index} style={{ flexDirection: 'row', paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                  {row.map((cell, cellIndex) => (
                    <Text key={cellIndex} style={{ width: Math.max(100, (report.data?.columns[cellIndex]?.length ?? 4) * 9), fontFamily: font.regular, fontSize: 11, color: colors.text, fontVariant: ['tabular-nums'] }}>
                      {String(cell)}
                    </Text>
                  ))}
                </View>
              ))}
              {!report.data.rows.length ? <Txt variant="small" tone="muted" style={{ paddingVertical: spacing.md }}>No records in this period.</Txt> : null}
              {report.data.rows.length > 40 ? (
                <Txt variant="small" tone="muted" style={{ paddingVertical: spacing.sm }}>
                  Showing 40 of {report.data.rows.length} rows. Export for the full list.
                </Txt>
              ) : null}
            </View>
          </ScrollView>
          {report.data.summary?.length ? (
            <View style={{ paddingHorizontal: spacing.lg, paddingVertical: spacing.md, backgroundColor: colors.bgSecondary }}>
              {report.data.summary.map((line) => (
                <Txt key={line} variant="smallStrong">{line}</Txt>
              ))}
            </View>
          ) : null}
        </Card>
      ) : null}

      <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg }}>
        <Button title="Export CSV" variant="outline" icon="download-outline" style={{ flex: 1 }} onPress={() => void exportCsv()} disabled={busy || !report.data} />
        <Button title="Export PDF" icon="document-outline" style={{ flex: 1 }} onPress={() => void exportPdf()} disabled={busy || !report.data} />
      </View>
      {message ? <Txt variant="small" tone="muted" style={{ marginTop: spacing.sm }}>{message}</Txt> : null}
      <View style={{ height: spacing.xl }} />
    </Screen>
  );
}
