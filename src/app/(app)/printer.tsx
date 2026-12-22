import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Switch, Text, View } from 'react-native';
import { Badge, Button, Card, Field, Header, Screen, SectionTitle, Segmented, Txt } from '@/components/ui';
import { getPrinterSettings, setSetting, SETTING_KEYS, type PrinterSettings } from '@/data/settings';
import { buildEscPos } from '@/print/escpos';
import { connectPrinter, connectedPrinterAddress, detectPaperWidth, disconnectPrinter, printerCapability, printBytes, scanPrinters } from '@/print/transport';
import { useTheme } from '@/theme/ThemeContext';
import { font, spacing } from '@/theme/tokens';

/** SEZNIK thermal printers pair as "SEZNIK DEV" or a similar name. */
function isSeznik(name: string | null | undefined): boolean {
  return /seznik/i.test(name ?? '');
}

export default function PrinterScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const [settings, setSettings] = useState<PrinterSettings | null>(null);
  const [devices, setDevices] = useState<{ name: string; address: string }[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [connected, setConnected] = useState<string | null>(null);
  const printer = useQuery({ queryKey: ['printer'], queryFn: getPrinterSettings });
  const capability = printerCapability();

  useEffect(() => {
    if (printer.data) setSettings(printer.data);
  }, [printer.data]);

  const width =
    settings && settings.autoPaper !== false
      ? detectPaperWidth(settings.name, settings.paperWidth)
      : (settings?.paperWidth ?? 58);

  const update = async (patch: Partial<PrinterSettings>) => {
    if (!settings) return;
    const next = { ...settings, ...patch };
    setSettings(next);
    await setSetting(SETTING_KEYS.PRINTER, next);
  };

  const scan = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const found = await scanPrinters();
      // SEZNIK printers first, so the common model is easy to pick.
      const sorted = [...found].sort((a, b) => Number(isSeznik(b.name)) - Number(isSeznik(a.name)));
      setDevices(sorted);
      setConnected(connectedPrinterAddress());
      const seznik = sorted.find((device) => isSeznik(device.name));
      setMessage(
        seznik
          ? `${seznik.name} found. Tap it to connect.`
          : found.length
            ? `${found.length} paired printer(s) found. Tap one to connect.`
            : 'No paired printers found. Pair the SEZNIK printer in Android Bluetooth settings first.',
      );
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Scan failed.');
    } finally {
      setBusy(false);
    }
  };

  const pick = async (device: { name: string; address: string }) => {
    setBusy(true);
    setMessage(null);
    try {
      await update({ address: device.address, name: device.name || settings?.name || 'Printer', connected: true });
      await connectPrinter(device.address);
      setConnected(device.address);
      setMessage(`Connected to ${device.name || device.address}. Tap Test print.`);
    } catch (e) {
      setConnected(null);
      setMessage(e instanceof Error ? e.message : 'Could not connect to the printer.');
    } finally {
      setBusy(false);
    }
  };

  const connect = async () => {
    if (!settings?.address) return;
    setBusy(true);
    setMessage(null);
    try {
      await connectPrinter(settings.address);
      setConnected(settings.address);
      setMessage('Printer connected. Tap Test print.');
    } catch (e) {
      setConnected(null);
      setMessage(e instanceof Error ? e.message : 'Could not connect to the printer.');
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    await disconnectPrinter();
    setConnected(null);
    setMessage('Printer disconnected.');
  };

  const testPrint = async () => {
    if (!settings) return;
    setBusy(true);
    setMessage(null);
    try {
      const bytes = buildEscPos(
        [
          { type: 'brand' },
          { type: 'text', text: 'PRINTER TEST', align: 'center', emphasis: 'bold' },
          { type: 'divider' },
          { type: 'row', left: 'Paper width', right: `${settings.autoPaper === false ? settings.paperWidth : detectPaperWidth(settings.name, settings.paperWidth)} mm` },
          { type: 'row', left: 'Font size', right: settings.fontSize },
          { type: 'text', text: 'If you can read this, printing works.', align: 'center' },
        ],
        settings.autoPaper === false ? settings.paperWidth : detectPaperWidth(settings.name, settings.paperWidth),
      );
      const result = await printBytes(bytes, settings.address);
      setConnected(result.printed ? settings.address : connectedPrinterAddress());
      setMessage(result.printed ? 'Test page sent to the printer.' : result.reason ?? 'Not printed.');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Print failed.');
    } finally {
      setBusy(false);
    }
  };

  if (!settings) {
    return (
      <Screen padded>
        <Header title="Printer" subtitle="Bluetooth thermal ESC/POS" onBack={() => router.back()} />
        <Txt variant="small" tone="muted" style={{ marginTop: spacing.xl }}>Loading printer settings…</Txt>
      </Screen>
    );
  }

  return (
    <Screen padded scroll>
      <Header
        title="Printer"
        subtitle="Bluetooth thermal ESC/POS"
        onBack={() => router.back()}
        right={
          <Badge
            label={capability !== 'native' ? 'No driver' : connected ? 'Connected' : 'Not connected'}
            tone={capability !== 'native' ? 'error' : connected ? 'success' : 'warning'}
          />
        }
      />

      <Card style={{ marginTop: spacing.lg }}>
        <Txt variant="smallStrong">Paper width</Txt>
        <View style={{ marginTop: spacing.sm }}>
          <Segmented
            options={[
              { label: 'Auto', value: 'auto' },
              { label: '58 mm', value: '58' },
              { label: '80 mm', value: '80' },
            ]}
            value={settings.autoPaper === false ? String(settings.paperWidth) : 'auto'}
            onChange={(value) =>
              value === 'auto'
                ? void update({ autoPaper: true })
                : void update({ autoPaper: false, paperWidth: Number(value) as 58 | 80 })
            }
          />
        </View>
        <Txt variant="small" tone="muted" style={{ marginTop: spacing.sm }}>
          {settings.autoPaper === false
            ? `Fixed at ${settings.paperWidth} mm.`
            : `Auto reads the printer name and prints for ${width} mm. SEZNIK DEV prints on 58 mm.`}
        </Txt>
        <View style={{ height: spacing.md }} />
        <Txt variant="smallStrong">Font size on paper</Txt>
        <View style={{ marginTop: spacing.sm }}>
          <Segmented
            options={[
              { label: 'Small', value: 'small' },
              { label: 'Normal', value: 'normal' },
              { label: 'Large', value: 'large' },
            ]}
            value={settings.fontSize}
            onChange={(value) => void update({ fontSize: value })}
          />
        </View>
      </Card>

      <SectionTitle title="Connection" />
      <Card>
        <Field label="Printer name" value={settings.name ?? ''} onChangeText={(value) => void update({ name: value })} placeholder="Counter printer" />
        <Field
          label="Bluetooth address"
          value={settings.address ?? ''}
          onChangeText={(value) => void update({ address: value })}
          placeholder="00:11:22:33:44:55"
          autoCapitalize="characters"
          hint="SEZNIK DEV is supported. Pair it in Android Bluetooth settings, then tap Scan printers."
        />
        {devices.length ? (
          <View style={{ marginBottom: spacing.md }}>
            {devices.map((device) => (
              <Pressable
                key={device.address}
                onPress={() => void pick(device)}
                accessibilityRole="button"
                accessibilityLabel={`Connect to ${device.name || device.address}`}
                style={({ pressed }) => ({
                  paddingVertical: 10,
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: spacing.sm,
                  borderBottomWidth: 1,
                  borderBottomColor: colors.border,
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <Txt variant="smallStrong" style={{ flex: 1 }}>{device.name || 'Printer'}</Txt>
                {isSeznik(device.name) ? <Badge label="SEZNIK" tone="brand" size="sm" /> : null}
                {connected === device.address ? <Badge label="Connected" tone="success" size="sm" /> : null}
                <Txt variant="small" tone="muted">{device.address}</Txt>
              </Pressable>
            ))}
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button title="Scan printers" variant="outline" style={{ flex: 1 }} onPress={() => void scan()} loading={busy} />
          <Button title={connected ? 'Connected' : 'Connect'} style={{ flex: 1 }} onPress={() => void connect()} disabled={busy || !settings.address || !!connected} />
        </View>
        <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm }}>
          <Button title="Test print" style={{ flex: 1 }} onPress={() => void testPrint()} disabled={busy} />
          {connected ? <Button title="Disconnect" variant="outline" style={{ flex: 1 }} onPress={() => void disconnect()} /> : null}
        </View>
        {message ? <Txt variant="small" tone="muted" style={{ marginTop: spacing.sm }}>{message}</Txt> : null}
        {capability !== 'native' ? (
          <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md }}>
            <Ionicons name="information-circle-outline" size={16} color={colors.textSecondary} style={{ marginTop: 1 }} />
            <Txt variant="small" tone="muted" style={{ flex: 1 }}>
              This build has no Bluetooth printer driver. Rebuild the app with the printer module, then pair the printer in Android Bluetooth settings.
            </Txt>
          </View>
        ) : null}
      </Card>

      <SectionTitle title="Printing rules" />
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6 }}>
          <View style={{ flex: 1 }}>
            <Txt variant="smallStrong">Auto print token</Txt>
            <Txt variant="small" tone="muted">Open print after a pay-at-end token</Txt>
          </View>
          <Switch value={settings.autoPrintToken} onValueChange={(value) => void update({ autoPrintToken: value })} trackColor={{ true: colors.brand, false: colors.border }} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6 }}>
          <View style={{ flex: 1 }}>
            <Txt variant="smallStrong">Auto print bill</Txt>
            <Txt variant="small" tone="muted">Open print after a completed sale</Txt>
          </View>
          <Switch value={settings.autoPrintBill} onValueChange={(value) => void update({ autoPrintBill: value })} trackColor={{ true: colors.brand, false: colors.border }} />
        </View>
        <Txt variant="small" tone="muted" style={{ marginTop: spacing.sm }}>
          Reprinting never creates a second transaction. The invoice number stays the same.
        </Txt>
      </Card>
      <View style={{ height: spacing.xxl }} />
    </Screen>
  );
}
