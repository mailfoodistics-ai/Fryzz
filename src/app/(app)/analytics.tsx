import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { BarChart, HorizontalBars } from '@/components/charts';
import { Card, Chip, Header, Screen, SectionTitle, Segmented, Txt } from '@/components/ui';
import {
  bestSellers,
  dailySalesSeries,
  hourlySales,
  productPerformance,
  rangeSummary,
  resolveRange,
  slowSellers,
  wastageSummary,
  weekdayPerformance,
} from '@/data/analytics';
import { ingredientConsumption } from '@/data/inventory';
import { addDays, istDate, prettyDateShort } from '@/lib/dates';
import { formatMilli, formatPaise, formatPaiseShort } from '@/lib/money';
import { PERMISSIONS } from '@/lib/permissions';
import { useAuth } from '@/state/auth';
import { useTheme } from '@/theme/ThemeContext';
import { font, spacing } from '@/theme/tokens';

type Tab = 'products' | 'sales' | 'inventory' | 'financial';

const PRESETS = [
  { label: 'Today', value: 'today' },
  { label: '7 days', value: '7d' },
  { label: '30 days', value: '30d' },
  { label: 'Month', value: 'month' },
];

export default function AnalyticsScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const can = useAuth((state) => state.can);
  const canFinancial = can(PERMISSIONS.REPORTS_FINANCIAL);
  const [tab, setTab] = useState<Tab>('products');
  const [preset, setPreset] = useState('30d');
  const range = useMemo(() => resolveRange(preset), [preset]);
  const today = istDate();

  const products = useQuery({ queryKey: ['productPerf', range.from, range.to], queryFn: () => productPerformance(range.from, range.to) });
  const best = useQuery({ queryKey: ['best', range.from, range.to], queryFn: () => bestSellers(range.from, range.to, 6) });
  const slow = useQuery({ queryKey: ['slow', range.from, range.to], queryFn: () => slowSellers(range.from, range.to, 6) });
  const weekdays = useQuery({ queryKey: ['weekday', range.from, range.to], queryFn: () => weekdayPerformance(range.from, range.to) });
  const series = useQuery({ queryKey: ['series', range.from, range.to], queryFn: () => dailySalesSeries(range.from, range.to) });
  const hourly = useQuery({ queryKey: ['hourly', today], queryFn: () => hourlySales(today) });
  const summary = useQuery({ queryKey: ['summary', range.from, range.to], queryFn: () => rangeSummary(range.from, range.to), enabled: canFinancial });
  const wastage = useQuery({ queryKey: ['wastage', range.from, range.to], queryFn: () => wastageSummary(range.from, range.to) });
  const consumption = useQuery({ queryKey: ['consumption', range.from, range.to], queryFn: () => ingredientConsumption(range.from, range.to) });

  const tabs: { label: string; value: Tab }[] = [
    { label: 'Products', value: 'products' },
    { label: 'Sales', value: 'sales' },
    { label: 'Stock', value: 'inventory' },
    ...(canFinancial ? [{ label: 'Money', value: 'financial' as Tab }] : []),
  ];

  return (
    <Screen padded scroll>
      <Header
        title="Analytics"
        subtitle={`${range.label} · ${prettyDateShort(range.from)} to ${prettyDateShort(range.to)}`}
        onBack={() => router.back()}
      />

      <View style={{ marginTop: spacing.lg }}>
        <Segmented options={tabs} value={tab} onChange={setTab} />
      </View>
      <View style={{ flexDirection: 'row', gap: spacing.xs, marginTop: spacing.md }}>
        {PRESETS.map((option) => (
          <Chip key={option.value} label={option.label} active={preset === option.value} onPress={() => setPreset(option.value)} />
        ))}
      </View>

      {tab === 'products' ? (
        <>
          <SectionTitle title="Best sellers" />
          <Card>
            {(best.data ?? []).length ? (
              <HorizontalBars data={(best.data ?? []).map((row) => ({ label: row.name, value: row.qty, caption: `${row.qty} sold` }))} />
            ) : (
              <Txt variant="small" tone="muted">No sales in this period.</Txt>
            )}
          </Card>
          <SectionTitle title="Slow movers" />
          <Card>
            <HorizontalBars data={(slow.data ?? []).map((row) => ({ label: row.name, value: row.qty, caption: `${row.qty} sold` }))} />
          </Card>
          <SectionTitle title="Revenue by item" />
          <Card padded={false}>
            <View style={{ paddingHorizontal: spacing.lg }}>
              {(products.data ?? []).map((row) => (
                <View key={row.menu_item_id} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                  <View style={{ flex: 1 }}>
                    <Txt variant="smallStrong">{row.name}</Txt>
                    <Txt variant="small" tone="muted">{row.qty} units · {row.orders} bills</Txt>
                  </View>
                  <Txt variant="smallStrong">{formatPaise(row.revenue)}</Txt>
                </View>
              ))}
              {!products.data?.length ? <Txt variant="small" tone="muted" style={{ paddingVertical: spacing.md }}>No completed sales yet.</Txt> : null}
            </View>
          </Card>
          <SectionTitle title="Weekday average" />
          <Card>
            <HorizontalBars data={(weekdays.data ?? []).map((row) => ({ label: row.weekday, value: row.averagePaise, caption: formatPaiseShort(row.averagePaise) }))} />
          </Card>
        </>
      ) : null}

      {tab === 'sales' ? (
        <>
          <SectionTitle title="Daily revenue" />
          <Card>
            <BarChart
              data={(series.data ?? []).map((row) => ({ label: row.date.slice(8), value: row.revenuePaise }))}
              formatLabel={(item) => item.label}
              height={130}
            />
          </Card>
          <SectionTitle title="Peak hours (today)" />
          <Card>
            <BarChart
              data={(hourly.data ?? []).filter((row) => row.hour >= 8 && row.hour <= 23).map((row) => ({ label: String(row.hour), value: row.revenuePaise }))}
              formatLabel={(row) => `${row.label}h`}
              height={100}
            />
          </Card>
          <SectionTitle title="Collections" />
          <Card>
            {[
              { label: 'Cash', value: summary.data?.cashPaise ?? 0 },
              { label: 'UPI', value: summary.data?.upiPaise ?? 0 },
              { label: 'Card', value: summary.data?.cardPaise ?? 0 },
              { label: 'Discounts given', value: summary.data?.discountsPaise ?? 0 },
              { label: 'Refunds', value: summary.data?.refundsPaise ?? 0 },
              { label: 'Pending payments', value: summary.data?.pendingPaise ?? 0 },
            ].map((row) => (
              <View key={row.label} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}>
                <Txt variant="small" tone="muted">{row.label}</Txt>
                <Txt variant="smallStrong">{formatPaise(row.value)}</Txt>
              </View>
            ))}
          </Card>
        </>
      ) : null}

      {tab === 'inventory' ? (
        <>
          <SectionTitle title="Ingredient usage" action={<Txt variant="small" tone="muted">{range.label}</Txt>} />
          <Card padded={false}>
            <View style={{ paddingHorizontal: spacing.lg }}>
              {(consumption.data ?? []).map((row) => (
                <View key={row.ingredient_id} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                  <View>
                    <Txt variant="smallStrong">{row.name}</Txt>
                    <Txt variant="small" tone="muted">{formatMilli(row.qty_milli)} {row.unit} used</Txt>
                  </View>
                  <Txt variant="smallStrong">{formatPaise(row.value_paise)}</Txt>
                </View>
              ))}
              {!consumption.data?.length ? <Txt variant="small" tone="muted" style={{ paddingVertical: spacing.md }}>No consumption recorded yet.</Txt> : null}
            </View>
          </Card>
          <SectionTitle title="Wastage" />
          <Card>
            {(wastage.data ?? []).map((row) => (
              <View key={row.name} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}>
                <Txt variant="small">{row.name} · {formatMilli(row.qty_milli)} {row.unit}</Txt>
                <Txt variant="smallStrong" tone="error">{formatPaise(row.value_paise)}</Txt>
              </View>
            ))}
            {!wastage.data?.length ? <Txt variant="small" tone="muted">No wastage recorded. Good.</Txt> : null}
          </Card>
          <Card style={{ marginTop: spacing.md }}>
            <Txt variant="small" tone="muted">
              Reorder when stock falls near the minimum level. Open Inventory → Running low for the current list.
            </Txt>
          </Card>
        </>
      ) : null}

      {tab === 'financial' && canFinancial ? (
        <>
          <SectionTitle title="Profit and loss" action={<Txt variant="small" tone="muted">{range.label}</Txt>} />
          <Card>
            {[
              { label: 'Revenue (net of refunds)', value: formatPaise(summary.data?.revenuePaise ?? 0) },
              { label: 'Tax collected', value: formatPaise(summary.data?.taxPaise ?? 0) },
              { label: 'Ingredient cost (consumed)', value: `-${formatPaise(summary.data?.ingredientCostPaise ?? 0)}` },
              { label: 'Gross profit', value: formatPaise(summary.data?.grossProfitPaise ?? 0) },
              { label: 'Operating expenses', value: `-${formatPaise(summary.data?.expensesPaise ?? 0)}` },
              { label: 'Salary paid', value: `-${formatPaise(summary.data?.salaryPaise ?? 0)}` },
              { label: 'Net profit', value: formatPaise(summary.data?.netProfitPaise ?? 0) },
              { label: 'Inventory purchases (cash out)', value: formatPaise(summary.data?.purchasesPaise ?? 0) },
            ].map((row) => (
              <View key={row.label} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 5 }}>
                <Txt variant="small" tone="muted">{row.label}</Txt>
                <Txt variant="smallStrong">{row.value}</Txt>
              </View>
            ))}
            <Txt variant="small" tone="muted" style={{ marginTop: spacing.sm }}>
              Purchases buy stock. Their cost is counted only when the stock is sold, so nothing is counted twice.
            </Txt>
          </Card>
        </>
      ) : null}
      <View style={{ height: spacing.xl }} />
    </Screen>
  );
}
