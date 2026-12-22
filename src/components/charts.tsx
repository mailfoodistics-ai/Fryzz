import { View, Text } from 'react-native';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

export function BarChart({
  data,
  formatLabel,
  height = 120,
  highlightLast = true,
}: {
  data: { label: string; value: number }[];
  formatLabel?: (item: { label: string; value: number }) => string;
  height?: number;
  highlightLast?: boolean;
}) {
  const { colors } = useTheme();
  const max = Math.max(1, ...data.map((item) => item.value));
  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', height, gap: 3 }}>
        {data.map((item, index) => {
          const ratio = item.value / max;
          const isLast = highlightLast && index === data.length - 1;
          return (
            <View key={`${item.label}-${index}`} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height: '100%' }}>
              <View
                style={{
                  width: '75%',
                  height: Math.max(item.value > 0 ? 3 : 1, ratio * (height - 18)),
                  backgroundColor: item.value === 0 ? colors.border : isLast ? colors.brand : `${colors.brandDark}66`,
                  borderRadius: 3,
                }}
              />
            </View>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', marginTop: 6 }}>
        {data.map((item, index) => (
          <View key={`label-${index}`} style={{ flex: 1, alignItems: 'center' }}>
            {formatLabel && (data.length <= 12 || index % 3 === 0) ? (
              <Text style={{ fontFamily: font.medium, fontSize: 9, color: colors.textSecondary }} numberOfLines={1}>
                {formatLabel(item)}
              </Text>
            ) : null}
          </View>
        ))}
      </View>
    </View>
  );
}

export function HorizontalBars({
  data,
  maxValue,
}: {
  data: { label: string; value: number; caption?: string }[];
  maxValue?: number;
}) {
  const { colors } = useTheme();
  const max = maxValue ?? Math.max(1, ...data.map((item) => item.value));
  return (
    <View style={{ gap: spacing.sm }}>
      {data.map((item) => (
        <View key={item.label}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 3 }}>
            <Text style={{ fontFamily: font.medium, fontSize: 13, color: colors.text, flex: 1 }} numberOfLines={1}>
              {item.label}
            </Text>
            <Text style={{ fontFamily: font.semibold, fontSize: 13, color: colors.textSecondary, fontVariant: ['tabular-nums'] }}>
              {item.caption ?? item.value}
            </Text>
          </View>
          <View style={{ height: 6, backgroundColor: colors.bgSecondary, borderRadius: 3 }}>
            <View
              style={{
                height: 6,
                width: `${Math.max(2, Math.min(100, (item.value / max) * 100))}%`,
                backgroundColor: colors.brand,
                borderRadius: 3,
              }}
            />
          </View>
        </View>
      ))}
    </View>
  );
}

export function Sparkline({ values, height = 40 }: { values: number[]; height?: number }) {
  const { colors } = useTheme();
  const max = Math.max(1, ...values);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', height, gap: 2 }}>
      {values.map((value, index) => (
        <View
          key={index}
          style={{
            flex: 1,
            height: Math.max(2, (value / max) * height),
            backgroundColor: index === values.length - 1 ? colors.brand : `${colors.brandDark}55`,
            borderRadius: 2,
          }}
        />
      ))}
    </View>
  );
}
