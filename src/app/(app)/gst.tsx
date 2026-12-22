import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import { Badge, Button, Card, Field, Header, Screen, SectionTitle, Segmented, Txt } from '@/components/ui';
import { getGstSettings, saveGstSettings } from '@/data/settings';
import { useTheme } from '@/theme/ThemeContext';
import { font, spacing } from '@/theme/tokens';

export default function GstScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [enabled, setEnabled] = useState(false);
  const [gstin, setGstin] = useState('');
  const [inclusive, setInclusive] = useState(true);
  const [prefix, setPrefix] = useState('FRZ');
  const [nextNo, setNextNo] = useState('1');
  const [place, setPlace] = useState('Karnataka');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  const gst = useQuery({ queryKey: ['gst'], queryFn: getGstSettings });

  useEffect(() => {
    if (!gst.data) return;
    setEnabled(!!gst.data.enabled);
    setGstin(gst.data.gstin ?? '');
    setInclusive(!!gst.data.inclusive);
    setPrefix(gst.data.invoice_prefix);
    setNextNo(String(gst.data.next_invoice_no));
    setPlace(gst.data.place_of_supply ?? 'Karnataka');
  }, [gst.data]);

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      if (enabled && gstin.trim() && gstin.trim().length !== 15) throw new Error('GSTIN must be 15 characters.');
      await saveGstSettings({
        enabled: enabled ? 1 : 0,
        gstin: gstin.trim() || null,
        inclusive: inclusive ? 1 : 0,
        invoice_prefix: prefix.trim() || 'FRZ',
        next_invoice_no: Math.max(1, Number(nextNo) || 1),
        place_of_supply: place.trim() || null,
      });
      await queryClient.invalidateQueries({ queryKey: ['gst'] });
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save GST settings.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen padded scroll>
      <Header title="GST and invoicing" subtitle="Rates are set per menu item" onBack={() => router.back()} />

      <Card style={{ marginTop: spacing.lg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Txt variant="bodyStrong">Charge GST</Txt>
            <Txt variant="small" tone="muted">Adds CGST and SGST lines to bills</Txt>
          </View>
          <Switch value={enabled} onValueChange={setEnabled} trackColor={{ true: colors.brand, false: colors.border }} />
        </View>
      </Card>

      {enabled ? (
        <View style={{ marginTop: spacing.md }}>
          <Field label="GSTIN" value={gstin} onChangeText={setGstin} autoCapitalize="characters" placeholder="29ABCDE1234F1Z5" />
          <Txt variant="smallStrong" style={{ marginBottom: spacing.sm }}>Menu prices</Txt>
          <Segmented
            options={[
              { label: 'GST included', value: 'inclusive' },
              { label: 'GST added', value: 'exclusive' },
            ]}
            value={inclusive ? 'inclusive' : 'exclusive'}
            onChange={(value) => setInclusive(value === 'inclusive')}
          />
          <View style={{ height: spacing.lg }} />
          <View style={{ flexDirection: 'row', gap: spacing.sm }}>
            <Field label="Invoice prefix" value={prefix} onChangeText={setPrefix} containerStyle={{ flex: 1 }} />
            <Field label="Next invoice number" value={nextNo} onChangeText={setNextNo} keyboardType="number-pad" containerStyle={{ flex: 1 }} />
          </View>
          <Field label="Place of supply" value={place} onChangeText={setPlace} />
        </View>
      ) : (
        <Card style={{ marginTop: spacing.md }}>
          <Txt variant="small" tone="muted">
            GST is off. Bills show one total with no tax breakup. Old invoices stay unchanged if you enable it later.
          </Txt>
        </Card>
      )}

      <View style={{ marginTop: spacing.xl, gap: spacing.sm }}>
        <Button title="Save GST settings" onPress={() => void save()} loading={busy} />
        {saved ? <Txt variant="small" tone="success">Saved.</Txt> : null}
        {error ? <Txt variant="small" tone="error">{error}</Txt> : null}
      </View>
      <View style={{ height: spacing.xxl }} />
    </Screen>
  );
}
