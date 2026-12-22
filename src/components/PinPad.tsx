import { Ionicons } from '@expo/vector-icons';
import { Pressable, Text, View } from 'react-native';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

export function PinDots({ length, filled, error }: { length: number; filled: number; error?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 12, marginVertical: spacing.lg }}>
      {Array.from({ length }).map((_, index) => (
        <View
          key={index}
          style={{
            width: 14,
            height: 14,
            borderRadius: 7,
            borderWidth: 1.5,
            borderColor: error ? colors.error : index < filled ? colors.text : colors.borderStrong,
            backgroundColor: index < filled ? (error ? colors.error : colors.text) : 'transparent',
          }}
        />
      ))}
    </View>
  );
}

export function PinPad({
  onDigit,
  onBackspace,
}: {
  onDigit: (digit: string) => void;
  onBackspace: () => void;
}) {
  const { colors } = useTheme();
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
  return (
    <View style={{ gap: spacing.sm }}>
      {[0, 1, 2].map((row) => (
        <View key={row} style={{ flexDirection: 'row', gap: spacing.md }}>
          {keys.slice(row * 3, row * 3 + 3).map((key) => (
            <PinKey key={key} label={key} onPress={() => onDigit(key)} />
          ))}
        </View>
      ))}
      <View style={{ flexDirection: 'row', gap: spacing.md }}>
        <View style={{ flex: 1 }} />
        <PinKey label="0" onPress={() => onDigit('0')} />
        <Pressable
          onPress={onBackspace}
          accessibilityRole="button"
          accessibilityLabel="Delete last digit"
          style={({ pressed }) => ({
            flex: 1,
            height: 60,
            borderRadius: radius.md,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: opaque(colors.bgSecondary),
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <Ionicons name="backspace-outline" size={24} color={colors.text} />
        </Pressable>
      </View>
    </View>
  );
}

function PinKey({ label, onPress }: { label: string; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => ({
        flex: 1,
        height: 60,
        borderRadius: radius.md,
        backgroundColor: pressed ? colors.border : colors.card,
        borderWidth: 1,
        borderColor: colors.border,
        alignItems: 'center',
        justifyContent: 'center',
      })}
    >
      <Text style={{ fontFamily: font.semibold, fontSize: 22, color: colors.text }}>{label}</Text>
    </Pressable>
  );
}

function opaque(color: string): string {
  return color;
}
