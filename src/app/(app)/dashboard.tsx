import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { BarChart, HorizontalBars } from '@/components/charts';
import { FadeIn } from '@/components/motion';
import { Badge, Card, Chip, Header, Screen, SectionTitle, Txt } from '@/components/ui';
import {
  bestSellers,
  dailySalesSeries,
  forecastNextDay,
  hourlySales,
  rangeSummary,
  resolveRange,
} from '@/data/analytics';
import { istDate, prettyDateShort } from '@/lib/dates';
import { formatPaise } from '@/lib/money';
import { useAuth } from '@/state/auth';
import { useTheme } from '@/theme/ThemeContext';
import { font, spacing } from '@/theme/tokens';

const PRESETS = [
  { label: 'Today', value: 'today' },
  { label: '7 days', value: '7d' },
  { label: '30 days', value: '30d' },
  { label: 'Month', value: 'month' },
];

export default function DashboardScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const user = useAuth((state) => state.user);
  const canFinancial = user?.role === 'admin';
  const [preset, setPreset] = useState('30d');
  const range = useMemo(() => resolveRange(preset), [preset]);
  const today = istDate();

  const summary = useQuery({ queryKey: ['summary', range.from, range.to], queryFn: () => rangeSummary(range.from, range.to) });
  const series = useQuery({ queryKey: ['series', range.from, range.to], queryFn: () => dailySalesSeries(range.from, range.to) });
  const best = useQuery({ queryKey: ['best', range.from, range.to], queryFn: () => bestSellers(range.from, range.to, 5) });
  const hourly = useQuery({ queryKey: ['hourly', today], queryFn: () => hourlySales(today) });
  const forecast = useQuery({ queryKey: ['forecast'], queryFn: () => forecastNextDay(), enabled: canFinancial });

  return (
    <Screen padded scroll>
      <Header
        title="Dashboard"
        subtitle={`${range.label} · ${prettyDateShort(range.from)} to ${prettyDateShort(range.to)}`}
        onBack={() => router.back()}
      />

      <View style={{ flexDirection: 'row', gap: spacing.xs, marginTop: spacing.lg }}>
        {PRESETS.map((option) => (
          <Chip key={option.value} label={option.label} active={preset === option.value} onPress={() => setPreset(option.value)} />
        ))}
      </View>

      <FadeIn delay={60}>
        <SectionTitle title="Overview" />
        <Card style={{ flexDirection: 'row', gap: spacing.md }}>
          <View style={{ flex: 1 }}>
            <Txt variant="small" tone="muted">Revenue</Txt>
            <Text style={{ fontFamily: font.bold, fontSize: 22, color: colors.text, fontVariant: ['tabular-nums'] }}>
              {formatPaise(summary.data?.revenuePaise ?? 0)}
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Txt variant="small" tone="muted">Orders</Txt>
            <Text style={{ fontFamily: font.bold, fontSize: 22, color: colors.text }}>{summary.data?.orderCount ?? 0}</Text>
          </View>
        </Card>
      </FadeIn>

      {canFinancial ? (
        <FadeIn delay={90}>
          <SectionTitle title="Financials" />
          <Card>
            <FinancialRow label="Revenue" value={formatPaise(summary.data?.revenuePaise ?? 0)} strong />
            <FinancialRow label="Ingredient cost" value={`-${formatPaise(summary.data?.ingredientCostPaise ?? 0)}`} />
            <FinancialRow label="Gross profit" value={formatPaise(summary.data?.grossProfitPaise ?? 0)} tone="success" />
            <FinancialRow label="Operating expenses" value={`-${formatPaise(summary.data?.expensesPaise ?? 0)}`} />
            <FinancialRow label="Salary paid" value={`-${formatPaise(summary.data?.salaryPaise ?? 0)}`} />
            <View style={{ height: 1, backgroundColor: colors.border, marginVertical: spacing.sm }} />
            <FinancialRow
              label="Estimated net profit"
              value={formatPaise(summary.data?.netProfitPaise ?? 0)}
              strong
              tone={(summary.data?.netProfitPaise ?? 0) >= 0 ? 'success' : 'error'}
            />
            <Txt variant="small" tone="muted" style={{ marginTop: spacing.sm }}>
              Purchases in period: {formatPaise(summary.data?.purchasesPaise ?? 0)}. Purchase cost counts only when stock is used.
            </Txt>
          </Card>
        </FadeIn>
      ) : null}

      <FadeIn delay={120}>
        <SectionTitle title="Trend" action={<Txt variant="small" tone="muted">{range.label}</Txt>} />
        <Card>
          <BarChart
            data={(series.data ?? []).slice(-14).map((point) => ({ label: point.date.slice(8), value: point.revenuePaise }))}
            formatLabel={(item) => item.label}
            height={120}
          />
        </Card>
      </FadeIn>

      {canFinancial ? (
        <FadeIn delay={150}>
          <SectionTitle title="Demand forecast" />
          <Card>
            {forecast.data?.available ? (
              <>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                  <View>
                    <Txt variant="small" tone="muted">Expected {forecast.data.weekday}</Txt>
                    <Txt variant="h2">{formatPaise(forecast.data.expectedRevenuePaise)}</Txt>
                  </View>
                  <Badge
                    label={`${forecast.data.confidence} confidence`}
                    tone={forecast.data.confidence === 'high' ? 'success' : forecast.data.confidence === 'medium' ? 'brand' : 'warning'}
                  />
                </View>
                <Txt variant="small" tone="muted" style={{ marginTop: 4 }}>
                  About {forecast.data.expectedOrders} orders. {forecast.data.basis}.
                </Txt>
              </>
            ) : (
              <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                <Ionicons name="analytics-outline" size={18} color={colors.textSecondary} />
                <Txt variant="small" tone="muted" style={{ flex: 1 }}>
                  {forecast.data?.reason ?? 'Not enough sales history for a forecast yet.'}
                </Txt>
              </View>
            )}
          </Card>
        </FadeIn>
      ) : null}

      <FadeIn delay={180}>
        <SectionTitle title="Best sellers" action={<Txt variant="small" tone="muted">{range.label}</Txt>} />
        <Card>
          {(best.data ?? []).length ? (
            <HorizontalBars data={(best.data ?? []).map((item) => ({ label: item.name, value: item.qty, caption: `${item.qty} sold` }))} />
          ) : (
            <Txt variant="small" tone="muted">No completed sales in this period yet.</Txt>
          )}
        </Card>
      </FadeIn>

      <FadeIn delay={210}>
        <SectionTitle title="Today by hour" />
        <Card>
          <BarChart
            data={hourly.data?.filter((point) => point.hour >= 8 && point.hour <= 23).map((point) => ({ label: String(point.hour), value: point.revenuePaise })) ?? []}
            formatLabel={(item) => `${item.label}h`}
            height={100}
          />
        </Card>
      </FadeIn>

      <View style={{ height: spacing.xl }} />
    </Screen>
  );
}

function FinancialRow({ label, value, strong, tone }: { label: string; value: string; strong?: boolean; tone?: 'success' | 'error' }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}>
      <Text style={{ fontFamily: strong ? font.semibold : font.regular, fontSize: 13, color: colors.textSecondary }}>{label}</Text>
      <Text
        style={{
          fontFamily: strong ? font.bold : font.medium,
          fontSize: strong ? 15 : 13,
          color: tone === 'success' ? colors.success : tone === 'error' ? colors.error : colors.text,
          fontVariant: ['tabular-nums'],
        }}
      >
        {value}
      </Text>
    </View>
  );
}
