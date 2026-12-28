import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { Button, Card, Header, Screen, Txt } from '@/components/ui';
import { FadeIn } from '@/components/motion';
import { spacing } from '@/theme/tokens';

export default function WelcomeScreen() {
  const router = useRouter();
  return (
    <Screen scroll padded>
      <Header title="FRYZ" subtitle="Food cart point of sale" fullBleed={false} />

      <FadeIn>
        <View style={{ paddingTop: spacing.xxl, paddingBottom: spacing.xl }}>
          <Txt variant="display">
            Run your cart with ease.
          </Txt>
          <Txt variant="small" tone="muted" style={{ marginTop: 8 }}>
            Billing, tokens, kitchen and reports. Every order goes straight to your other phones.
          </Txt>
        </View>
      </FadeIn>

      <FadeIn delay={120}>
        <Card style={{ gap: spacing.md }}>
          <Button
            title="Create a new cart"
            variant="dark"
            size="lg"
            onPress={() => router.replace('/onboarding')}
          />
          <Button
            title="I already have an account"
            variant="outline"
            size="lg"
            onPress={() => router.replace('/login')}
          />
        </Card>
      </FadeIn>

    </Screen>
  );
}
