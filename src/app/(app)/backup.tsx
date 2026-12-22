import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Badge, Button, Card, Header, Screen, SectionTitle, Txt } from '@/components/ui';
import { createBackup, pickBackupFile, restoreBackup } from '@/data/backup';
import { clearDemoData, isDemoMode } from '@/data/demo';
import { useTheme } from '@/theme/ThemeContext';
import { font, spacing } from '@/theme/tokens';

export default function BackupScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmRestore, setConfirmRestore] = useState<string | null>(null);

  const backup = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await createBackup();
      setMessage(`Backup created: ${result.rows} rows from ${result.tables} tables. Share or save the JSON file.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Backup failed.');
    } finally {
      setBusy(false);
    }
  };

  const chooseRestore = async () => {
    setError(null);
    setMessage(null);
    try {
      const json = await pickBackupFile();
      if (!json) return;
      JSON.parse(json);
      setConfirmRestore(json);
    } catch {
      setError('This file is not a valid FRYZ backup.');
    }
  };

  const doRestore = async () => {
    if (!confirmRestore || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await restoreBackup(confirmRestore);
      setConfirmRestore(null);
      setMessage(`Restored ${result.rows} rows. All screens now use the restored data.`);
      await queryClient.invalidateQueries();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Restore failed.');
    } finally {
      setBusy(false);
    }
  };

  const removeDemo = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const demo = await isDemoMode();
      if (!demo) {
        setMessage('Demo mode is not active on this device.');
        return;
      }
      await clearDemoData();
      setMessage('Demo records removed. Your business, users and settings are kept.');
      await queryClient.invalidateQueries();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not clear demo data.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen padded scroll>
      <Header title="Backup & restore" subtitle="Works without the internet" onBack={() => router.back()} />

      <Card style={{ marginTop: spacing.lg }}>
        <Txt variant="bodyStrong">Full business backup</Txt>
        <Txt variant="small" tone="muted" style={{ marginTop: 4 }}>
          Exports every table (orders, payments, menu, stock, kitchen, staff, expenses) to one JSON file. Keep a copy on Google Drive or email it to yourself.
        </Txt>
        <Button title="Create backup" icon="download-outline" style={{ marginTop: spacing.md }} onPress={() => void backup()} loading={busy} />
      </Card>

      <Card style={{ marginTop: spacing.md }}>
        <Txt variant="bodyStrong">Restore from backup</Txt>
        <Txt variant="small" tone="muted" style={{ marginTop: 4 }}>
          Replaces all local records with the contents of the backup file. Use only on a phone you want to reset to that backup.
        </Txt>
        <Button title="Choose backup file" icon="cloud-upload-outline" variant="outline" style={{ marginTop: spacing.md }} onPress={() => void chooseRestore()} disabled={busy} />
        {confirmRestore ? (
          <View style={{ marginTop: spacing.md, backgroundColor: colors.bgSecondary, borderRadius: 12, padding: spacing.md }}>
            <Txt variant="smallStrong">Replace all local data with this backup?</Txt>
            <Txt variant="small" tone="muted">This cannot be undone.</Txt>
            <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm }}>
              <Button title="Cancel" variant="outline" size="sm" style={{ flex: 1 }} onPress={() => setConfirmRestore(null)} />
              <Button title="Restore" variant="danger" size="sm" style={{ flex: 1 }} onPress={() => void doRestore()} loading={busy} />
            </View>
          </View>
        ) : null}
      </Card>

      <Card style={{ marginTop: spacing.md }}>
        <Txt variant="bodyStrong">Demo data</Txt>
        <Txt variant="small" tone="muted" style={{ marginTop: 4 }}>
          Removes sample menu, stock and sales that were added for trials. Real records created by you are not touched by demo seeding.
        </Txt>
        <Button title="Remove demo records" variant="outline" style={{ marginTop: spacing.md }} onPress={() => void removeDemo()} disabled={busy} />
      </Card>

      {message ? <Txt variant="small" tone="success" style={{ marginTop: spacing.md }}>{message}</Txt> : null}
      {error ? <Txt variant="small" tone="error" style={{ marginTop: spacing.md }}>{error}</Txt> : null}
      <View style={{ height: spacing.xxl }} />
    </Screen>
  );
}
