import { View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius } from '@/theme/tokens';

export function BrandMark({ size = 44, showWordmark = false }: { size?: number; showWordmark?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size * 0.28,
          backgroundColor: colors.brand,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Ionicons name="fast-food" size={size * 0.5} color="#202321" />
      </View>
      {showWordmark ? (
        <View>
          <Text style={{ fontFamily: font.bold, fontSize: size * 0.42, letterSpacing: 1.5, color: colors.text }}>FRYZ</Text>
          <Text style={{ fontFamily: font.medium, fontSize: 9, letterSpacing: 2, color: colors.textSecondary }}>FOOD CART POS</Text>
        </View>
      ) : null}
    </View>
  );
}
