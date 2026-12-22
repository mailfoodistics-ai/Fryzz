import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import { Badge, Button, Card, Field, Header, Screen, SectionTitle, Segmented, Txt } from '@/components/ui';
import { DEFAULT_RECEIPT, getPrinterSettings, getReceiptSettings, setSetting, SETTING_KEYS, type ReceiptSettings } from '@/data/settings';
import { useTheme } from '@/theme/ThemeContext';
import { font, spacing } from '@/theme/tokens';

export default function ReceiptSettingsScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const [settings, setSettings] = useState<ReceiptSettings>(DEFAULT_RECEIPT);
  const [paperWidth, setPaperWidth] = useState<'58' | '80'>('58');
  const [saved, setSaved] = useState(false);
  const receipt = useQuery({ queryKey: ['receipt'], queryFn: getReceiptSettings });
  const printer = useQuery({ queryKey: ['printer'], queryFn: getPrinterSettings });

  useEffect(() => {
    if (receipt.data) setSettings(receipt.data);
  }, [receipt.data]);
  useEffect(() => {
    if (printer.data) setPaperWidth(String(printer.data.paperWidth) as '58' | '80');
  }, [printer.data]);

  const save = async () => {
    await setSetting(SETTING_KEYS.RECEIPT, settings);
    if (printer.data) await setSetting(SETTING_KEYS.PRINTER, { ...printer.data, autoPaper: false, paperWidth: Number(paperWidth) });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <Screen padded scroll>
      <Header title="Receipt template" subtitle="Token and bill layouts" onBack={() => router.back()} />

      <Card style={{ marginTop: spacing.lg }}>
        <Txt variant="smallStrong">Paper width</Txt>
        <View style={{ marginTop: spacing.sm }}>
          <Segmented options={[{ label: '58 mm', value: '58' }, { label: '80 mm', value: '80' }]} value={paperWidth} onChange={setPaperWidth} />
        </View>
      </Card>

      <SectionTitle title="Text" />
      <Field label="Header note" value={settings.headerNote} onChangeText={(value) => setSettings({ ...settings, headerNote: value })} placeholder="FRESH FRIES · MADE TO ORDER" />
      <Field label="Thank-you message" value={settings.thankYou} onChangeText={(value) => setSettings({ ...settings, thankYou: value })} />
      <Field label="Footer note" value={settings.footerNote} onChangeText={(value) => setSettings({ ...settings, footerNote: value })} multiline />

      <SectionTitle title="Show on bill" />
      <Card>
        {[
          { key: 'showAddress' as const, label: 'Cart address and landmark' },
          { key: 'showPhone' as const, label: 'Phone number' },
          { key: 'showInvoiceNo' as const, label: 'Invoice number' },
          { key: 'showGst' as const, label: 'GST breakup (when enabled)' },
          { key: 'showQr' as const, label: 'Order QR (SCAN TO VIEW ORDER)' },
        ].map((row) => (
          <View key={row.key} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 7 }}>
            <Txt variant="small">{row.label}</Txt>
            <Switch value={!!settings[row.key]} onValueChange={() => setSettings({ ...settings, [row.key]: !settings[row.key] })} trackColor={{ true: colors.brand, false: colors.border }} />
          </View>
        ))}
      </Card>

      <Card style={{ marginTop: spacing.md }}>
        <Txt variant="smallStrong">Token template is fixed</Txt>
        <Txt variant="small" tone="muted" style={{ marginTop: 4 }}>
          The token has only the FRYZ mark, the token number, the order QR and the scan instruction. No items or prices.
        </Txt>
      </Card>

      <View style={{ marginTop: spacing.xl, gap: spacing.sm }}>
        <Button title="Save template" onPress={() => void save()} />
        {saved ? <Txt variant="small" tone="success">Saved.</Txt> : null}
        <Button title="Open printer settings" variant="outline" onPress={() => router.push('/printer')} />
      </View>
      <View style={{ height: spacing.xxl }} />
    </Screen>
  );
}
