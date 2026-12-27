import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { BrandMark } from '@/components/BrandMark';
import { Button, Card, Field, Header, Screen, Txt } from '@/components/ui';
import { FadeIn } from '@/components/motion';
import { authenticateByEmail, normalizeEmail, saveSession, validateAccount } from '@/data/auth';
import { applyConfirmLink, type ConfirmResult } from '@/data/emailConfirm';
import { getBusiness } from '@/data/settings';
import { homeForRole } from '@/lib/roles';
import { isSupabaseConfigured } from '@/lib/supabase';
import { useAuth } from '@/state/auth';
import { useTheme } from '@/theme/ThemeContext';
import { spacing } from '@/theme/tokens';

export default function LoginScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const setUser = useAuth((state) => state.setUser);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [hasBusiness, setHasBusiness] = useState<boolean | null>(null);
  const [confirm, setConfirm] = useState<ConfirmResult | null>(null);
  const cloud = isSupabaseConfigured();

  useEffect(() => {
    getBusiness()
      .then((business) => setHasBusiness(!!business))
      .catch(() => setHasBusiness(false));
  }, []);

  // The confirmation email opens this page with the answer in the link. Show it
  // here, so the person does not need another screen.
  useEffect(() => {
    let alive = true;
    const read = (url: string | null) => {
      applyConfirmLink(url)
        .then((result) => {
          if (alive && result) setConfirm(result);
        })
        .catch(() => undefined);
    };
    void Linking.getInitialURL().then(read).catch(() => undefined);
    const subscription = Linking.addEventListener('url', (event) => read(event.url));
    return () => {
      alive = false;
      subscription.remove();
    };
  }, []);

  const signIn = useCallback(async () => {
    if (checking) return;
    setError(null);
    try {
      validateAccount({ email, password });
      setChecking(true);
      const user = await authenticateByEmail(normalizeEmail(email), password);
      await saveSession(user);
      setUser(user);
      router.replace(homeForRole(user.role) as never);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign in failed.');
    } finally {
      setChecking(false);
    }
  }, [checking, email, password, router, setUser]);

  return (
    <Screen scroll padded>
      <Header title="Sign in" subtitle="Use the email and password for your cart account." onBack={() => router.replace('/welcome')} fullBleed={false} />

      {confirm ? (
        <FadeIn>
          <Card
            style={{
              marginTop: spacing.md,
              borderColor: confirm.ok ? colors.success : colors.error,
              borderWidth: 1,
            }}
          >
            <Txt variant="small" tone={confirm.ok ? 'success' : 'error'}>
              {confirm.ok ? '✓ ' : '✕ '}
              {confirm.text}
            </Txt>
          </Card>
        </FadeIn>
      ) : null}

      <FadeIn>
        <View style={{ paddingTop: spacing.md, paddingBottom: spacing.lg }}>
          <BrandMark size={48} showWordmark />
        </View>
      </FadeIn>

      <FadeIn delay={90}>
      {hasBusiness === false && !cloud ? (
        <Card>
          <Txt variant="bodyStrong">No cart on this device</Txt>
          <Txt variant="small" tone="muted" style={{ marginTop: 4 }}>
            Create the cart and owner account first.
          </Txt>
          <Button title="Create a new cart" variant="dark" onPress={() => router.replace('/onboarding')} style={{ marginTop: spacing.md }} />
          <Button title="Back" variant="ghost" onPress={() => router.replace('/welcome')} style={{ marginTop: spacing.sm }} />
        </Card>
      ) : hasBusiness === null ? (
        <Card style={{ alignItems: 'center', paddingVertical: spacing.xl }}>
          <ActivityIndicator color={colors.brand} />
          <Txt variant="small" tone="muted" style={{ marginTop: spacing.sm }}>
            Checking this device…
          </Txt>
        </Card>
      ) : (
        <Card>
          <Field
            label="Email"
            value={email}
            onChangeText={(value) => {
              setEmail(value);
              setError(null);
            }}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="owner@example.com"
            textContentType="emailAddress"
          />
          <Field
            label="Password"
            value={password}
            onChangeText={(value) => {
              setPassword(value);
              setError(null);
            }}
            secureTextEntry
            placeholder="Your password"
            textContentType="password"
          />

          {hasBusiness === false ? (
            <Txt variant="small" tone="muted" style={{ marginTop: spacing.sm }}>
New phone? Sign in. Your cart downloads from the cloud after the sign-in.
            </Txt>
          ) : null}

          {!cloud ? (
            <Txt variant="small" tone="muted" style={{ marginTop: spacing.sm }}>
              Cloud sign-in is not set up. Add your Supabase URL and anon key in .env to use Supabase auth.
            </Txt>
          ) : null}

          {error ? (
            <Txt variant="small" tone="error" style={{ marginTop: spacing.sm }}>
              {error}
            </Txt>
          ) : null}

          <Button
            title={checking ? 'Signing in…' : 'Sign in'}
            onPress={() => void signIn()}
            disabled={checking || !email.trim() || !password}
            loading={checking}
            variant="dark"
            size="lg"
            style={{ marginTop: spacing.lg }}
          />
        </Card>
      )}
      </FadeIn>
    </Screen>
  );
}
