import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { Button, Card, Field, Header, Screen, SectionTitle, Txt } from '@/components/ui';
import { getBusiness, getUpiSettings, saveBusiness, setSetting, SETTING_KEYS } from '@/data/settings';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

export default function BusinessScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    name: '',
    cartName: '',
    phone: '',
    email: '',
    address: '',
    landmark: '',
    mapsUrl: '',
    latitude: '',
    longitude: '',
    logoUri: '',
  });
  const [upiId, setUpiId] = useState('');
  const [merchantName, setMerchantName] = useState('');
  const [upiEnabled, setUpiEnabled] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const business = useQuery({ queryKey: ['business'], queryFn: getBusiness });
  const upi = useQuery({ queryKey: ['upi'], queryFn: getUpiSettings });

  useEffect(() => {
    if (business.data) {
      setForm({
        name: business.data.name,
        cartName: business.data.cart_name ?? '',
        phone: business.data.phone ?? '',
        email: business.data.email ?? '',
        address: business.data.address ?? '',
        landmark: business.data.landmark ?? '',
        mapsUrl: business.data.maps_url ?? '',
        latitude: business.data.latitude ?? '',
        longitude: business.data.longitude ?? '',
        logoUri: business.data.logo_uri ?? '',
      });
    }
  }, [business.data]);

  useEffect(() => {
    if (upi.data) {
      setUpiId(upi.data.upiId);
      setMerchantName(upi.data.merchantName);
      setUpiEnabled(upi.data.enabled);
    }
  }, [upi.data]);

  const pickLogo = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.5, allowsEditing: true, aspect: [1, 1] });
    if (!result.canceled && result.assets[0]) setForm({ ...form, logoUri: result.assets[0].uri });
  };

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      if (!form.name.trim()) throw new Error('Business name is required.');
      await saveBusiness({
        name: form.name.trim(),
        cart_name: form.cartName.trim() || null,
        logo_uri: form.logoUri || null,
        phone: form.phone.trim() || null,
        email: form.email.trim() || null,
        address: form.address.trim() || null,
        landmark: form.landmark.trim() || null,
        maps_url: form.mapsUrl.trim() || null,
        latitude: form.latitude.trim() || null,
        longitude: form.longitude.trim() || null,
      });
      await setSetting(SETTING_KEYS.UPI, { upiId: upiId.trim(), merchantName: merchantName.trim() || form.name.trim(), enabled: upiEnabled && !!upiId.trim() });
      await queryClient.invalidateQueries({ queryKey: ['business'] });
      await queryClient.invalidateQueries({ queryKey: ['upi'] });
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen padded scroll>
      <Header title="Business profile" subtitle="Shown on bills and public order pages" onBack={() => router.back()} />

      <Pressable onPress={pickLogo} style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center', marginTop: spacing.lg, marginBottom: spacing.md }} accessibilityRole="button">
        <View style={{ width: 64, height: 64, borderRadius: radius.lg, backgroundColor: colors.bgSecondary, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
          {form.logoUri ? <Image source={{ uri: form.logoUri }} style={{ width: 64, height: 64 }} /> : <Ionicons name="camera-outline" size={22} color={colors.textSecondary} />}
        </View>
        <Txt variant="small" tone="muted">Tap to change the logo</Txt>
      </Pressable>

      <Field label="Business name" value={form.name} onChangeText={(value) => setForm({ ...form, name: value })} />
      <Field label="Cart name" value={form.cartName} onChangeText={(value) => setForm({ ...form, cartName: value })} />
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <Field label="Phone" value={form.phone} onChangeText={(value) => setForm({ ...form, phone: value })} keyboardType="phone-pad" containerStyle={{ flex: 1 }} />
        <Field label="Email" value={form.email} onChangeText={(value) => setForm({ ...form, email: value })} keyboardType="email-address" autoCapitalize="none" containerStyle={{ flex: 1 }} />
      </View>
      <Field label="Address" value={form.address} onChangeText={(value) => setForm({ ...form, address: value })} multiline />
      <Field label="Landmark" value={form.landmark} onChangeText={(value) => setForm({ ...form, landmark: value })} />
      <Field label="Google Maps link" value={form.mapsUrl} onChangeText={(value) => setForm({ ...form, mapsUrl: value })} autoCapitalize="none" placeholder="https://maps.google.com/…" />
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <Field label="Latitude" value={form.latitude} onChangeText={(value) => setForm({ ...form, latitude: value })} containerStyle={{ flex: 1 }} keyboardType="numbers-and-punctuation" />
        <Field label="Longitude" value={form.longitude} onChangeText={(value) => setForm({ ...form, longitude: value })} containerStyle={{ flex: 1 }} keyboardType="numbers-and-punctuation" />
      </View>
      <Txt variant="small" tone="muted">Update the location when the cart moves.</Txt>

      <SectionTitle title="UPI" />
      <Card>
        <Field label="UPI ID" value={upiId} onChangeText={setUpiId} autoCapitalize="none" placeholder="cart@upi" />
        <Field label="Merchant name" value={merchantName} onChangeText={setMerchantName} placeholder="FRYZ Food Cart" />
        <Pressable onPress={() => setUpiEnabled(!upiEnabled)} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <Ionicons name={upiEnabled ? 'checkbox' : 'square-outline'} size={20} color={upiEnabled ? colors.brandDark : colors.textSecondary} />
          <Txt variant="small">Show UPI and split payments at checkout</Txt>
        </Pressable>
      </Card>

      <View style={{ marginTop: spacing.xl, gap: spacing.sm }}>
        <Button title="Save changes" onPress={() => void save()} loading={busy} />
        {saved ? <Txt variant="small" tone="success">Saved.</Txt> : null}
        {error ? <Txt variant="small" tone="error">{error}</Txt> : null}
      </View>
      <View style={{ height: spacing.xxl }} />
    </Screen>
  );
}
