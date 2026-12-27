import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Pressable, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useUpdateCheck } from '@/data/useUpdateCheck';
import { useTheme } from '@/theme/ThemeContext';
import { font, spacing } from '@/theme/tokens';

/**
 * Asks the update link for a new release every two minutes. When a newer build
 * exists, a small bar shows at the top. Nothing downloads until the user taps
 * the bar. Every phone of the shop shows it: owner, manager, waiter, kitchen.
 */
export function UpdateBanner({ href }: { href: string }) {
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const updateCheck = useUpdateCheck();
  const version = updateCheck.data?.hasUpdate ? updateCheck.data.latest.version : null;

  if (!version) return null;
  return (
    <Pressable
      onPress={() => router.push(href as never)}
      accessibilityRole="button"
      accessibilityLabel={`Version ${version} is ready. Tap to update.`}
      style={{
        backgroundColor: colors.darkBg,
        // Keep the text below the status bar.
        paddingTop: insets.top + 10,
        paddingBottom: 10,
        paddingHorizontal: spacing.lg,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
      }}
    >
      <Ionicons name="cloud-download-outline" size={16} color={colors.brand} />
      <Text style={{ fontFamily: font.semibold, fontSize: 12, color: '#F7F4EC' }}>
        Version {version} is ready. Tap to update.
      </Text>
    </Pressable>
  );
}
