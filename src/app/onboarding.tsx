import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Image, Pressable, Switch, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BrandMark } from '@/components/BrandMark';
import { Button, Card, Field, Header, Screen, Txt } from '@/components/ui';
import { createUser, registerDevice, validateAccount } from '@/data/auth';
import { seedDemoData } from '@/data/demo';
import { ensureExpenseCategories } from '@/data/expenses';
import { createBusiness, DEFAULT_RECEIPT, saveGstSettings, setSetting, SETTING_KEYS } from '@/data/settings';
import { useAppStatus } from '@/state/app';
import { useTheme } from '@/theme/ThemeContext';
import { radius, spacing } from '@/theme/tokens';

export default function SetupScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const setConfigured = useAppStatus((state) => state.setConfigured);

  const [step, setStep] = useState(0);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [businessName, setBusinessName] = useState('FRYZ');
  const [logoUri, setLogoUri] = useState<string | null>(null);
  const [ownerName, setOwnerName] = useState('Owner');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [demoData, setDemoData] = useState(false);

  const pickLogo = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.6, allowsEditing: true, aspect: [1, 1] });
    if (!result.canceled && result.assets[0]) setLogoUri(result.assets[0].uri);
  };

  const next = () => {
    setError(null);
    if (!businessName.trim()) {
      setError('Enter the cart name.');
      return;
    }
    if (step === 0) {
      setStep(1);
      return;
    }
    try {
      validateAccount({ email, password });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Enter a valid email and password.');
      return;
    }
    void finish();
  };

  const finish = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const business = await createBusiness({
        name: businessName.trim(),
        cartName: businessName.trim(),
        logoUri,
        phone: null,
        email: null,
        address: null,
        landmark: null,
      });
      await setSetting(SETTING_KEYS.UPI, { upiId: '', merchantName: businessName.trim(), enabled: false });
      await setSetting(SETTING_KEYS.WORKFLOW, 'immediate');
      await setSetting(SETTING_KEYS.RECEIPT, DEFAULT_RECEIPT);
      await setSetting(SETTING_KEYS.PRINTER, {
        name: null,
        address: null,
        paperWidth: 58,
        fontSize: 'normal',
        autoPrintToken: true,
        autoPrintBill: true,
        connected: false,
      });
      await saveGstSettings({ enabled: 0, gstin: null, inclusive: 1, cgst_rate: 0, sgst_rate: 0, igst_rate: 0 });
      await createUser({ businessId: business.id, name: ownerName.trim() || 'Owner', email, password, role: 'admin', signUpCloud: true });
      await registerDevice();
      await ensureExpenseCategories();
      if (demoData) await seedDemoData();
      setConfigured(true);
      router.replace('/login');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Setup failed. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen padded>
      <Header
        title="Create cart"
        subtitle={step === 0 ? 'Step 1 of 2 · Cart details' : 'Step 2 of 2 · Owner account'}
        onBack={() => (step === 0 ? router.replace('/welcome') : setStep(0))}
        fullBleed={false}
      />

      {step === 0 ? (
        <View>
          <View style={{ paddingTop: spacing.sm, paddingBottom: spacing.lg }}>
            <BrandMark size={40} showWordmark />
          </View>
          <Text style={{ fontSize: 26, fontWeight: '700', color: colors.text, letterSpacing: -0.6 }}>Your cart</Text>
          <Txt variant="small" tone="muted" style={{ marginTop: 4, marginBottom: spacing.xl }}>
            Add a name and a logo. You can change both later.
          </Txt>

          <Pressable onPress={pickLogo} accessibilityRole="button" style={{ alignItems: 'center', marginBottom: spacing.xl }}>
            <View style={{ width: 104, height: 104, borderRadius: radius.lg, backgroundColor: colors.bgSecondary, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
              {logoUri ? (
                <Image source={{ uri: logoUri }} style={{ width: '100%', height: '100%' }} />
              ) : (
                <Ionicons name="camera-outline" size={28} color={colors.textSecondary} />
              )}
            </View>
            <Txt variant="smallStrong" tone="brand" style={{ marginTop: spacing.sm }}>
              {logoUri ? 'Change logo' : 'Add logo (optional)'}
            </Txt>
          </Pressable>

          <Field label="Cart name" value={businessName} onChangeText={setBusinessName} placeholder="FRYZ Food Cart" autoFocus />
        </View>
      ) : (
        <View>
          <Text style={{ fontSize: 26, fontWeight: '700', color: colors.text, letterSpacing: -0.6 }}>Owner account</Text>
          <Txt variant="small" tone="muted" style={{ marginTop: 4, marginBottom: spacing.xl }}>
            This is the main account. You can add managers later in More → Managers.
          </Txt>
          <Field label="Your name" value={ownerName} onChangeText={setOwnerName} placeholder="Owner name" />
          <Field
            label="Email"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="owner@example.com"
            textContentType="emailAddress"
          />
          <Field
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            placeholder="At least 6 characters"
            textContentType="newPassword"
          />
          <Card style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing.sm }}>
            <View style={{ flex: 1, paddingRight: spacing.md }}>
              <Txt variant="bodyStrong">Load sample data</Txt>
              <Txt variant="small" tone="muted">Menu, stock and sales for testing.</Txt>
            </View>
            <Switch value={demoData} onValueChange={setDemoData} trackColor={{ true: colors.brand, false: colors.border }} />
          </Card>
        </View>
      )}

      {error ? (
        <Txt variant="small" tone="error" style={{ marginTop: spacing.md }}>
          {error}
        </Txt>
      ) : null}

      <View style={{ marginTop: spacing.xl, gap: spacing.sm }}>
        <Button title={step === 0 ? 'Next' : 'Create cart'} onPress={next} loading={saving} disabled={saving} variant="dark" size="lg" />
        <Pressable onPress={() => router.replace('/login')} accessibilityRole="button" style={{ alignItems: 'center', paddingVertical: 8 }}>
          <Txt variant="small" tone="muted">I already have an account</Txt>
        </Pressable>
      </View>
    </Screen>
  );
}
