import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { Badge, Button, Card, Header, Screen, Txt } from '@/components/ui';
import {
  checkForUpdate,
  currentVersion,
  downloadAndInstallUpdate,
  formatBytes,
  RELEASE_MANIFEST_URL,
} from '@/data/appUpdates';
import { useTheme } from '@/theme/ThemeContext';
import { spacing } from '@/theme/tokens';

/**
 * Update screen. The release link is fixed in src/data/appUpdates.ts, so this
 * screen only shows the installed version and one Check button.
 */
export default function UpdatesScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const installed = currentVersion();

  const [checking, setChecking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Awaited<ReturnType<typeof checkForUpdate>> | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [received, setReceived] = useState<{ bytes: number; total: number }>({ bytes: 0, total: 0 });

  const check = async () => {
    setChecking(true);
    setError(null);
    setMessage(null);
    try {
      const next = await checkForUpdate();
      setResult(next);
      setMessage(next.hasUpdate ? `Version ${next.latest.version} is ready.` : 'You have the newest version.');
    } catch (e) {
      setResult(null);
      const text = e instanceof Error ? e.message : 'Could not check for updates.';
      setError(text.includes('404') ? 'No version is published yet. Try again after the first release.' : text);
    } finally {
      setChecking(false);
    }
  };

  const install = async () => {
    if (!result || downloading) return;
    setDownloading(true);
    setProgress(0);
    setReceived({ bytes: 0, total: 0 });
    setError(null);
    setMessage('Downloading the new version…');
    try {
      await downloadAndInstallUpdate(
        result.latest.apkUrl,
        (next) => {
          setProgress(next.percent);
          setReceived({ bytes: next.bytes, total: next.total });
        },
        result.latest.version,
      );
      setMessage('Download done. Android now asks you to install. Tap Install.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not download the update.');
      setMessage(null);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Screen padded scroll>
      <Header title="App updates" subtitle="Install a new version" onBack={() => router.back()} />

      <View style={{ marginTop: spacing.lg, gap: spacing.sm }}>
        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View>
              <Txt variant="meta" tone="muted">INSTALLED VERSION</Txt>
              <Txt variant="h2">v{installed.version}</Txt>
              <Txt variant="small" tone="muted">Build {installed.versionCode}</Txt>
            </View>
            <Badge label={result?.hasUpdate ? 'Update ready' : 'Current'} tone={result?.hasUpdate ? 'brand' : 'success'} />
          </View>
        </Card>

        {result ? (
          <Card>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm }}>
              <Txt variant="bodyStrong">Version {result.latest.version}</Txt>
              {result.latest.sizeBytes ? <Txt variant="small" tone="muted">{formatBytes(result.latest.sizeBytes)}</Txt> : null}
            </View>
            {result.latest.notes ? <Txt variant="small" tone="muted">{result.latest.notes}</Txt> : null}
            {result.hasUpdate ? (
              <>
                {downloading ? (
                  <View style={{ marginTop: spacing.md }}>
                    <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.bgSecondary, overflow: 'hidden' }}>
                      <View style={{ height: 8, width: `${progress}%`, backgroundColor: colors.brand }} />
                    </View>
                    <Txt variant="small" tone="muted" style={{ marginTop: 6 }}>
                      {progress > 0
                        ? `Downloading… ${progress}%`
                        : received.bytes > 0
                          ? `Downloading… ${formatBytes(received.bytes)}${received.total > 0 ? ` of ${formatBytes(received.total)}` : ''}`
                          : 'Starting the download…'}
                    </Txt>
                  </View>
                ) : null}
                <Button
                  title={downloading ? (progress > 0 ? `Downloading… ${progress}%` : 'Starting…') : 'Download and install'}
                  icon="download-outline"
                  onPress={() => void install()}
                  disabled={downloading}
                  style={{ marginTop: spacing.md }}
                />
              </>
            ) : null}
          </Card>
        ) : null}

        <Button
          title={checking ? 'Checking…' : 'Check for updates'}
          icon="refresh"
          variant="dark"
          disabled={checking}
          onPress={() => void check()}
        />

        {message ? <Txt variant="small" tone="success">{message}</Txt> : null}
        {error ? <Txt variant="small" tone="error">{error}</Txt> : null}
      </View>
    </Screen>
  );
}
