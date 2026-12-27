import 'react-native-gesture-handler';
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, useFonts } from '@expo-google-fonts/inter';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { NotificationsBridge } from '@/components/NotificationsBridge';
import { initDatabase } from '@/db/client';
import { getBusiness } from '@/data/settings';
import { isDemoMode } from '@/data/demo';
import { useAppStatus } from '@/state/app';
import { useAuth } from '@/state/auth';
import { useThemeStore } from '@/state/theme';
import { darkTheme, lightTheme, ThemeContext } from '@/theme/ThemeContext';
import { font, spacing } from '@/theme/tokens';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 15_000, retry: 0, refetchOnWindowFocus: false },
    mutations: { retry: 0 },
  },
});

export default function RootLayout() {
  const { dark, setDark } = useThemeStore();
  const [fontsLoaded] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold });
  const { ready, setReady, setConfigured, bootError, setBootError } = useAppStatus();
  const [themeChecked, setThemeChecked] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        await initDatabase();
        // One-time clear for the move from testing to real use. The login, the
        // shop details, the printer and the cloud link stay.
        const { resetLocalDataOnce, clearCloudSnapshots } = await import('@/db/reset');
        // A failed clear must never stop the app from opening. The phone can
        // still use its own data, and setup can start.
        let cleared = false;
        try {
          cleared = await resetLocalDataOnce();
        } catch (error) {
          console.warn('Data reset skipped:', error instanceof Error ? error.message : error);
        }
        const business = await getBusiness();
        if (!active) return;
        setConfigured(!!business);
        // Stay logged in: put the saved account back before the first screen shows.
        if (business) {
          const { restoreSession } = await import('@/data/auth');
          const savedUser = await restoreSession().catch(() => null);
          if (savedUser) useAuth.getState().setUser(savedUser);
        }
        if (!active) return;
        setReady(true);
        if (cleared) void clearCloudSnapshots();
        // Theme preference is stored in business settings.
        if (business) {
          const { getSetting } = await import('@/data/settings');
          const preference = await getSetting<'light' | 'dark'>('theme', 'light');
          setDark(preference === 'dark');
          const demo = await isDemoMode();
          if (demo) {
            const { setSetting } = await import('@/data/settings');
            await setSetting('demo_mode', true);
          }
        }
      } catch (error) {
        if (active) setBootError(error instanceof Error ? error.message : 'Could not open the local database.');
      } finally {
        if (active) setThemeChecked(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [setBootError, setConfigured, setDark, setReady]);

  const colors = dark ? darkTheme : lightTheme;
  const themeValue = useMemo(() => ({ colors, dark, setDark }), [colors, dark, setDark]);

  if (!ready || !fontsLoaded || !themeChecked) {
    return (
      <BootSplash
        color={colors.brand}
        background={colors.bg}
        textColor={colors.text}
        mutedColor={colors.textSecondary}
        error={bootError}
      />
    );
  }

  return (
    <SafeAreaProvider>
      <GestureHandlerRootView style={{ flex: 1 }}>
      <QueryClientProvider client={queryClient}>
        <ThemeContext.Provider value={themeValue}>
          <StatusBar style={dark ? 'light' : 'dark'} />
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: colors.bg },
              animation: 'slide_from_right',
            }}
          >
            <Stack.Screen name="index" options={{ animation: 'none' }} />
            <Stack.Screen name="welcome" options={{ animation: 'fade', gestureEnabled: false }} />
            <Stack.Screen name="onboarding" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="login" options={{ animation: 'slide_from_right' }} />
            <Stack.Screen name="(app)" options={{ gestureEnabled: false }} />
            <Stack.Screen name="(waiter)" options={{ gestureEnabled: false }} />
            <Stack.Screen name="(kitchen)" options={{ gestureEnabled: false }} />
          </Stack>
          {/* One place for order alerts: a banner while the app is open, a
              system notification while it is not. */}
          <NotificationsBridge />
        </ThemeContext.Provider>
      </QueryClientProvider>
      </GestureHandlerRootView>
    </SafeAreaProvider>
  );
}

/** Branded start screen: the logo fades in, then a soft breathing pulse. */
function BootSplash({
  color,
  background,
  textColor,
  mutedColor,
  error,
}: {
  color: string;
  background: string;
  textColor: string;
  mutedColor: string;
  error: string | null;
}) {
  const appear = useRef(new Animated.Value(0)).current;
  const breathe = useRef(new Animated.Value(0.9)).current;
  const float = useRef(new Animated.Value(0)).current;
  const letters = ['F', 'R', 'Y', 'Z'];
  const letterAnims = useRef(letters.map(() => new Animated.Value(0))).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(appear, { toValue: 1, duration: 420, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.stagger(
        90,
        letterAnims.map((value) =>
          Animated.spring(value, { toValue: 1, friction: 6, tension: 120, useNativeDriver: true }),
        ),
      ),
    ]).start();
    const breatheLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(breathe, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(breathe, { toValue: 0.9, duration: 900, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );
    const floatLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(float, { toValue: -6, duration: 1100, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(float, { toValue: 0, duration: 1100, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );
    breatheLoop.start();
    floatLoop.start();
    return () => {
      breatheLoop.stop();
      floatLoop.stop();
    };
  }, [appear, breathe, float, letterAnims]);

  return (
    // The start screen paints its own background, so the text never sits on a
    // dark system window and disappears.
    <View style={[styles.loading, { backgroundColor: background }]}>
      <Animated.View
        style={{
          opacity: appear,
          transform: [{ translateY: float }, { scale: Animated.multiply(appear, breathe) }],
        }}
      >
        <View style={{ width: 80, height: 80, borderRadius: 24, backgroundColor: color, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="fast-food" size={40} color="#202321" />
        </View>
      </Animated.View>
      <Animated.View style={{ opacity: appear, alignItems: 'center', gap: 8 }}>
        <View style={{ flexDirection: 'row' }}>
          {letters.map((letter, index) => (
            <Animated.Text
              key={letter}
              style={[
                styles.brand,
                {
                  color: textColor,
                  opacity: letterAnims[index],
                  transform: [
                    {
                      translateY: letterAnims[index].interpolate({ inputRange: [0, 1], outputRange: [10, 0] }),
                    },
                  ],
                },
              ]}
            >
              {letter}
            </Animated.Text>
          ))}
        </View>
        {error ? (
          <Text style={[styles.loadingText, { color: mutedColor, maxWidth: 300 }]}>{error}</Text>
        ) : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <ActivityIndicator size="small" color={mutedColor} />
            <Text style={[styles.loadingText, { color: mutedColor }]}>Starting your cart…</Text>
          </View>
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.xl, paddingHorizontal: spacing.xl, overflow: 'visible' },
  brand: { fontFamily: font.bold, fontSize: 26, letterSpacing: 3, lineHeight: 34 },
  loadingText: { fontFamily: font.medium, fontSize: 12, textAlign: 'center' },
});
