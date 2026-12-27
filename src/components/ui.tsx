import { Ionicons } from '@expo/vector-icons';
import { forwardRef, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Animated,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type KeyboardTypeOptions,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Pulse } from '@/components/motion';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, shadow, spacing, type as typeScale } from '@/theme/tokens';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** Pulsing placeholder block used while data loads. */
export function Skeleton({
  height = 12,
  width = '100%' as number | `${number}%`,
  radius: blockRadius = radius.sm,
  style,
}: {
  height?: number;
  width?: number | `${number}%`;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  return (
    <Pulse min={0.35} max={0.85}>
      <View style={[{ height, width, borderRadius: blockRadius, backgroundColor: colors.bgSecondary }, style]} />
    </Pulse>
  );
}

/** Centered spinner with a label, for screens that load first. */
export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingVertical: spacing.xxl }}>
      <Animated.View style={{ transform: [{ scale: 1 }] }}>
        <ActivityIndicator size="large" color={colors.brand} />
      </Animated.View>
      <Text style={[typeScale.small, { color: colors.textSecondary }]}>{label}</Text>
    </View>
  );
}

export function Screen({
  children,
  scroll = false,
  padded = true,
  style,
  edges = ['top', 'bottom'],
}: {
  children: ReactNode;
  scroll?: boolean;
  padded?: boolean;
  style?: StyleProp<ViewStyle>;
  edges?: ('top' | 'bottom' | 'left' | 'right')[];
}) {
  const { colors } = useTheme();
  const body = (
    <View style={[{ flex: 1, backgroundColor: colors.bg }, padded && { paddingHorizontal: spacing.lg }, style]}>
      {children}
    </View>
  );
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={edges}>
      {/* Every form on a screen moves up with the keyboard. Padding works on
          Android too, where the edge-to-edge window does not resize. */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding" keyboardVerticalOffset={0}>
        {scroll ? (
          <ScrollView
            contentContainerStyle={{ paddingBottom: spacing.xxxl * 2, paddingHorizontal: padded ? spacing.lg : 0 }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
        ) : (
          body
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Header({
  title,
  subtitle,
  right,
  onBack,
  leading,
  fullBleed = true,
}: {
  title: string;
  subtitle?: ReactNode;
  right?: ReactNode;
  onBack?: () => void;
  leading?: ReactNode;
  fullBleed?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        minHeight: 64,
        marginHorizontal: fullBleed ? -spacing.lg : 0,
        marginTop: spacing.sm,
        marginBottom: spacing.md,
        paddingHorizontal: spacing.md,
        paddingVertical: spacing.sm,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        backgroundColor: colors.card,
        borderRadius: radius.lg,
        borderWidth: 1,
        borderColor: colors.border,
        ...shadow.card,
      }}
    >
      {onBack ? (
        <Pressable
          onPress={onBack}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={({ pressed }) => [
            {
              width: 40,
              height: 40,
              borderRadius: radius.pill,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: colors.bgSecondary,
              opacity: pressed ? 0.6 : 1,
              transform: [{ scale: pressed ? 0.94 : 1 }],
            },
          ]}
        >
          <Ionicons name="chevron-back" size={22} color={colors.text} />
        </Pressable>
      ) : null}
      {leading}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[typeScale.h2, { color: colors.text }]} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          typeof subtitle === 'string' ? (
            <Text style={[typeScale.small, { color: colors.textSecondary, marginTop: 2 }]} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: 2 }}>{subtitle}</View>
          )
        ) : null}
      </View>
      {right ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 0 }}>{right}</View> : null}
    </View>
  );
}

export function Txt({
  children,
  variant = 'body',
  tone = 'default',
  align,
  numberOfLines,
  style,
}: {
  children: ReactNode;
  variant?: keyof typeof typeScale;
  tone?: 'default' | 'muted' | 'brand' | 'success' | 'warning' | 'error' | 'inverse';
  align?: 'left' | 'center' | 'right';
  numberOfLines?: number;
  style?: StyleProp<TextStyle>;
}) {
  const { colors } = useTheme();
  const toneColor =
    tone === 'muted'
      ? colors.textSecondary
      : tone === 'brand'
        ? colors.brandDark
        : tone === 'success'
          ? colors.success
          : tone === 'warning'
            ? colors.warning
            : tone === 'error'
              ? colors.error
              : tone === 'inverse'
                ? colors.card
                : colors.text;
  return (
    <Text
      numberOfLines={numberOfLines}
      style={[typeScale[variant], { color: toneColor }, align ? { textAlign: align } : null, style]}
    >
      {children}
    </Text>
  );
}

export function Card({
  children,
  style,
  onPress,
  padded = true,
  tone,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  padded?: boolean;
  tone?: 'default' | 'brand' | 'dark';
}) {
  const { colors } = useTheme();
  const backgroundColor = tone === 'brand' ? colors.brand : tone === 'dark' ? colors.darkCard : colors.card;
  const content = (
    <View
      style={[
        {
          backgroundColor,
          borderRadius: radius.lg,
          borderWidth: tone ? 0 : 1,
          borderColor: colors.border,
          padding: padded ? spacing.lg : 0,
          ...(tone === 'default' ? shadow.card : null),
        },
        style,
      ]}
    >
      {children}
    </View>
  );
  if (!onPress) return content;
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [{ opacity: pressed ? 0.9 : 1, transform: [{ scale: pressed ? 0.985 : 1 }] }]}
      accessibilityRole="button"
    >
      {content}
    </Pressable>
  );
}

export function Button({
  title,
  onPress,
  variant = 'primary',
  size = 'md',
  icon,
  disabled,
  loading,
  full = true,
  style,
}: {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'dark' | 'outline' | 'ghost' | 'danger' | 'success';
  size?: 'sm' | 'md' | 'lg';
  icon?: IconName;
  disabled?: boolean;
  loading?: boolean;
  full?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const height = size === 'lg' ? 56 : size === 'sm' ? 40 : 48;
  const background =
    variant === 'primary'
      ? colors.brand
      : variant === 'dark'
        ? colors.text
        : variant === 'danger'
          ? colors.error
          : variant === 'success'
            ? colors.success
            : 'transparent';
  const textColor =
    variant === 'primary' ? '#202321' : variant === 'outline' || variant === 'ghost' ? colors.text : colors.card;
  const borderColor = variant === 'outline' ? colors.borderStrong : 'transparent';
  const inactive = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inactive }}
      style={({ pressed }) => [
        {
          height,
          borderRadius: radius.md,
          backgroundColor: background,
          borderWidth: variant === 'outline' ? 1 : 0,
          borderColor,
          paddingHorizontal: size === 'sm' ? spacing.md : spacing.lg,
          alignItems: 'center',
          justifyContent: 'center',
          flexDirection: 'row',
          gap: 8,
          opacity: inactive ? 0.5 : pressed ? 0.85 : 1,
          alignSelf: full ? 'stretch' : 'flex-start',
          transform: [{ scale: pressed && !inactive ? 0.98 : 1 }],
          ...(variant === 'primary' || variant === 'danger' || variant === 'dark' ? shadow.card : null),
        },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={textColor} size="small" /> : null}
      {icon && !loading ? <Ionicons name={icon} size={size === 'sm' ? 16 : 18} color={textColor} /> : null}
      <Text
        style={[
          size === 'sm' ? typeScale.smallStrong : typeScale.bodyStrong,
          { color: textColor, fontFamily: font.semibold },
        ]}
      >
        {title}
      </Text>
    </Pressable>
  );
}

export function IconButton({
  icon,
  onPress,
  label,
  tone = 'default',
  size = 44,
}: {
  icon: IconName;
  onPress: () => void;
  label: string;
  tone?: 'default' | 'brand' | 'danger';
  size?: number;
}) {
  const { colors } = useTheme();
  const background = tone === 'brand' ? colors.brand : tone === 'danger' ? `${colors.error}18` : colors.bgSecondary;
  const color = tone === 'brand' ? '#202321' : tone === 'danger' ? colors.error : colors.text;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => [
        { width: size, height: size, borderRadius: radius.md, backgroundColor: background, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.7 : 1 },
      ]}
    >
      <Ionicons name={icon} size={20} color={color} />
    </Pressable>
  );
}

export function Badge({
  label,
  tone = 'neutral',
  size = 'md',
}: {
  label: string;
  tone?: 'neutral' | 'brand' | 'success' | 'warning' | 'error' | 'dark';
  size?: 'sm' | 'md';
}) {
  const { colors } = useTheme();
  const map = {
    neutral: { bg: colors.bgSecondary, fg: colors.textSecondary },
    brand: { bg: '#F6E7CB', fg: colors.brandDark },
    success: { bg: '#DDEBE3', fg: colors.success },
    warning: { bg: '#F7E7CE', fg: colors.warning },
    error: { bg: '#F5DEDE', fg: colors.error },
    dark: { bg: colors.text, fg: colors.card },
  } as const;
  const theme = map[tone];
  return (
    <View
      style={{
        backgroundColor: theme.bg,
        borderRadius: radius.pill,
        paddingHorizontal: size === 'sm' ? 8 : 10,
        paddingVertical: size === 'sm' ? 2 : 4,
        alignSelf: 'flex-start',
      }}
    >
      <Text style={[typeScale.meta, { color: theme.fg, fontFamily: font.semibold }]}>{label.toUpperCase()}</Text>
    </View>
  );
}

export function StatTile({
  label,
  value,
  hint,
  icon,
  tone = 'default',
  style,
}: {
  label: string;
  value: string;
  hint?: string;
  icon?: IconName;
  tone?: 'default' | 'dark' | 'brand';
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const dark = tone !== 'default';
  return (
    <View
      style={[
        {
          flex: 1,
          minWidth: 140,
          backgroundColor: tone === 'brand' ? colors.brand : tone === 'dark' ? colors.darkCard : colors.card,
          borderRadius: radius.lg,
          borderWidth: tone === 'default' ? 1 : 0,
          borderColor: colors.border,
          padding: spacing.lg,
        },
        style,
      ]}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text
          style={[typeScale.meta, { color: tone === 'brand' ? '#5A4215' : dark ? colors.textSecondary : colors.textSecondary }]}
          numberOfLines={1}
        >
          {label.toUpperCase()}
        </Text>
        {icon ? (
          <Ionicons name={icon} size={16} color={tone === 'brand' ? '#5A4215' : colors.textSecondary} />
        ) : null}
      </View>
      <Text
        style={[
          { fontSize: 26, lineHeight: 32, fontFamily: font.bold, letterSpacing: -0.6, marginTop: 6, color: dark ? '#F7F4EC' : colors.text, fontVariant: ['tabular-nums'] },
          tone === 'brand' ? { color: '#202321' } : null,
        ]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Text>
      {hint ? (
        <Text
          style={[typeScale.small, { color: tone === 'brand' ? '#4B3A15' : colors.textSecondary, marginTop: 2 }]}
          numberOfLines={1}
        >
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

export function SectionTitle({ title, action }: { title: string; action?: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.sm, marginTop: spacing.xl }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexShrink: 1 }}>
        <View style={{ width: 3, height: 15, borderRadius: 2, backgroundColor: colors.brand }} />
        <Text style={[typeScale.h3, { color: colors.text }]}>{title}</Text>
      </View>
      {action}
    </View>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { label: string; value: T }[];
  value: T;
  onChange: (value: T) => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', backgroundColor: colors.bgSecondary, borderRadius: radius.md, padding: 3, gap: 2 }}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <Pressable
            key={option.value}
            onPress={() => onChange(option.value)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            style={{
              flex: 1,
              minHeight: 38,
              borderRadius: radius.sm,
              backgroundColor: active ? colors.card : 'transparent',
              alignItems: 'center',
              justifyContent: 'center',
              paddingHorizontal: 6,
              ...(active ? shadow.card : null),
            }}
          >
            <Text
              style={[typeScale.smallStrong, { color: active ? colors.text : colors.textSecondary }]}
              numberOfLines={1}
              adjustsFontSizeToFit
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Chip({ label, active, onPress, icon }: { label: string; active?: boolean; onPress: () => void; icon?: IconName }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={({ pressed }) => ({
        height: 36,
        paddingHorizontal: spacing.md,
        borderRadius: radius.pill,
        backgroundColor: active ? colors.text : colors.card,
        borderWidth: 1,
        borderColor: active ? colors.text : colors.border,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        justifyContent: 'center',
        opacity: pressed ? 0.75 : 1,
        transform: [{ scale: pressed ? 0.97 : 1 }],
      })}
    >
      {icon ? <Ionicons name={icon} size={14} color={active ? colors.card : colors.textSecondary} /> : null}
      <Text style={[typeScale.smallStrong, { color: active ? colors.card : colors.text }]}>{label}</Text>
    </Pressable>
  );
}

export const Field = forwardRef<React.ComponentRef<typeof TextInput>, {
  label?: string;
  hint?: string;
  error?: string;
  right?: ReactNode;
  containerStyle?: StyleProp<ViewStyle>;
} & TextInputProps>(({ label, hint, error, right, containerStyle, style, ...rest }, ref) => {
  const { colors } = useTheme();
  return (
    <View style={[{ marginBottom: spacing.md }, containerStyle]}>
      {label ? (
        <Text style={[typeScale.smallStrong, { color: colors.textSecondary, marginBottom: 6 }]}>{label}</Text>
      ) : null}
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: colors.card,
          borderRadius: radius.md,
          borderWidth: 1,
          borderColor: error ? colors.error : colors.border,
          paddingHorizontal: spacing.md,
          minHeight: 48,
        }}
      >
        <TextInput
          ref={ref as never}
          placeholderTextColor={colors.textSecondary}
          style={[{ flex: 1, color: colors.text, fontFamily: font.regular, fontSize: 15, paddingVertical: 12 }, style]}
          {...rest}
        />
        {right}
      </View>
      {error ? <Text style={[typeScale.small, { color: colors.error, marginTop: 4 }]}>{error}</Text> : null}
      {hint && !error ? <Text style={[typeScale.small, { color: colors.textSecondary, marginTop: 4 }]}>{hint}</Text> : null}
    </View>
  );
});

Field.displayName = 'Field';

export function Divider({ style }: { style?: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  return <View style={[{ height: 1, backgroundColor: colors.border }, style]} />;
}

export function EmptyState({
  icon = 'cube-outline',
  title,
  message,
  action,
}: {
  icon?: IconName;
  title: string;
  message?: string;
  action?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: spacing.xxl, paddingHorizontal: spacing.lg }}>
      <View
        style={{
          width: 56,
          height: 56,
          borderRadius: radius.pill,
          backgroundColor: colors.bgSecondary,
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: spacing.md,
        }}
      >
        <Ionicons name={icon} size={26} color={colors.textSecondary} />
      </View>
      <Text style={[typeScale.bodyStrong, { color: colors.text, textAlign: 'center' }]}>{title}</Text>
      {message ? (
        <Text style={[typeScale.small, { color: colors.textSecondary, textAlign: 'center', marginTop: 4, maxWidth: 280 }]}>
          {message}
        </Text>
      ) : null}
      {action ? <View style={{ marginTop: spacing.lg }}>{action}</View> : null}
    </View>
  );
}

export function Sheet({
  visible,
  onClose,
  title,
  children,
  footer,
  tall,
}: {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  footer?: ReactNode;
  tall?: boolean;
}) {
  const { colors } = useTheme();
  return (
    // No statusBarTranslucent: the Android modal window must resize with the
    // keyboard, and that flag stops the resize.
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        // Padding works on Android too. A translucent modal does not resize
        // with the keyboard, so the fields must move up above it.
        behavior="padding"
        keyboardVerticalOffset={0}
        style={{ flex: 1, backgroundColor: 'rgba(20,22,20,0.45)', justifyContent: 'flex-end' }}
      >
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close sheet" />
        <View
          style={{
            backgroundColor: colors.bg,
            borderTopLeftRadius: radius.xl,
            borderTopRightRadius: radius.xl,
            maxHeight: tall ? '92%' : '78%',
            paddingBottom: spacing.lg,
          }}
        >
          <View style={{ alignItems: 'center', paddingTop: spacing.sm }}>
            <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: colors.borderStrong }} />
          </View>
          {title ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.sm }}>
              <Text style={[typeScale.h2, { color: colors.text }]}>{title}</Text>
              <IconButton icon="close" label="Close" onPress={onClose} />
            </View>
          ) : null}
          <ScrollView
            style={{ paddingHorizontal: spacing.lg }}
            // Extra room below the last field, so the keyboard never covers it.
            contentContainerStyle={{ paddingBottom: spacing.xxxl, paddingTop: spacing.sm }}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
          >
            {children}
          </ScrollView>
          {footer ? <View style={{ paddingHorizontal: spacing.lg, paddingTop: spacing.sm }}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function Row({
  title,
  subtitle,
  left,
  right,
  onPress,
  style,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  left?: ReactNode;
  right?: ReactNode;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  const content = (
    <View
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.md,
          paddingVertical: spacing.md,
          minHeight: 56,
        },
        style,
      ]}
    >
      {left}
      <View style={{ flex: 1 }}>
        {typeof title === 'string' ? <Text style={[typeScale.bodyStrong, { color: colors.text }]} numberOfLines={1}>{title}</Text> : title}
        {typeof subtitle === 'string' ? (
          <Text style={[typeScale.small, { color: colors.textSecondary, marginTop: 1 }]} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : (
          subtitle
        )}
      </View>
      {right}
    </View>
  );
  if (!onPress) return content;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => ({ opacity: pressed ? 0.7 : 1 })}>
      {content}
    </Pressable>
  );
}

export function ListRow({
  icon,
  title,
  subtitle,
  value,
  onPress,
  tint,
}: {
  icon: IconName;
  title: string;
  subtitle?: string;
  value?: string;
  onPress: () => void;
  tint?: string;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        paddingVertical: spacing.md,
        minHeight: 56,
        opacity: pressed ? 0.65 : 1,
      })}
    >
      <View style={{ width: 38, height: 38, borderRadius: 10, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name={icon} size={19} color={tint ?? colors.brandDark} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={[typeScale.bodyStrong, { color: colors.text }]}>{title}</Text>
        {subtitle ? <Text style={[typeScale.small, { color: colors.textSecondary }]}>{subtitle}</Text> : null}
      </View>
      {value ? <Text style={[typeScale.smallStrong, { color: colors.textSecondary }]}>{value}</Text> : null}
      <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
    </Pressable>
  );
}

export function ProgressBar({ value, tone = 'brand' }: { value: number; tone?: 'brand' | 'success' | 'error' }) {
  const { colors } = useTheme();
  const color = tone === 'success' ? colors.success : tone === 'error' ? colors.error : colors.brand;
  return (
    <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.bgSecondary, overflow: 'hidden' }}>
      <View style={{ height: 6, width: `${Math.min(100, Math.max(0, value))}%`, backgroundColor: color }} />
    </View>
  );
}

export function KeyboardNumberInput(props: TextInputProps & { keyboardType?: KeyboardTypeOptions }) {
  return <Field {...props} keyboardType={props.keyboardType ?? 'decimal-pad'} />;
}

export const uiStyles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
});
