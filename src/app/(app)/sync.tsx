import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import type { Session } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, Card, Chip, Field, Header, Screen, SectionTitle, Txt } from '@/components/ui';
import { getBusiness, getSetting, getSyncSettings, setSetting, SETTING_KEYS, type SyncSettings } from '@/data/settings';
import { prettyDateTime } from '@/lib/dates';
import { hasSecureSessionStorage, isSupabaseConfigured, supabase } from '@/lib/supabase';
import { runCloudCheck, type CloudCheck } from '@/sync/cloudCheck';
import { readableSyncError, resetFailedBackoff, syncQueueDetails } from '@/sync/supabaseEngine';
import { pullSharedData, syncCloudMembers } from '@/sync/supabaseSnapshot';
import { useAuth } from '@/state/auth';
import { useSync } from '@/state/sync';
import { useTheme } from '@/theme/ThemeContext';
import { spacing } from '@/theme/tokens';

type CloudBusiness = { id: string; name: string };

export default function SyncScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const sync = useSync();
  const actor = useAuth((state) => state.user);
  const [form, setForm] = useState<SyncSettings>({ baseUrl: null, token: null, publicBaseUrl: '' });
  const [saved, setSaved] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [cloudBusinesses, setCloudBusinesses] = useState<CloudBusiness[]>([]);
  const [cloudBusinessId, setCloudBusinessId] = useState<string | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [cloudMessage, setCloudMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [secureStorageAvailable, setSecureStorageAvailable] = useState<boolean | null>(null);
  const [blockNote, setBlockNote] = useState<string | null>(null);
  const [memberSyncResult, setMemberSyncResult] = useState<string | null>(null);
  const [memberSyncBusy, setMemberSyncBusy] = useState(false);
  const [pullBusy, setPullBusy] = useState(false);
  const [pullMessage, setPullMessage] = useState<string | null>(null);
  const [check, setCheck] = useState<CloudCheck | null>(null);
  const [checkBusy, setCheckBusy] = useState(false);

  const startCheck = async () => {
    if (checkBusy) return;
    setCheckBusy(true);
    try {
      setCheck(await runCloudCheck());
    } finally {
      setCheckBusy(false);
    }
  };

  /** Forgets which rows this phone already sent, so one sync sends them again. */
  const resendAll = async () => {
    setCloudMessage(null);
    await setSetting('cloud_row_hashes', {});
    await sync.sync();
    setCloudMessage('Every row of this phone is marked to send again. The next sync sends them.');
  };

  const blockReason = !isSupabaseConfigured()
    ? 'add the Supabase URL and anon key to the app, then rebuild.'
    : !sync.online
      ? 'this phone is offline. Check the internet and try again.'
      : !session
        ? 'sign in with the owner cloud email and password. Sign out from More, then log in again.'
        : null;

  const settings = useQuery({ queryKey: ['sync-settings'], queryFn: getSyncSettings });
  const queue = useQuery({ queryKey: ['syncQueue'], queryFn: () => syncQueueDetails(30) });
  const business = useQuery({ queryKey: ['business'], queryFn: getBusiness });

  useEffect(() => {
    if (settings.data) setForm({ baseUrl: settings.data.baseUrl ?? '', token: settings.data.token ?? '', publicBaseUrl: settings.data.publicBaseUrl ?? '' });
  }, [settings.data]);

  useEffect(() => {
    void hasSecureSessionStorage().then(setSecureStorageAvailable);
    void supabase.auth.getSession().then(({ data }) => setSession(data.session));
    void getSetting<string | null>('supabase_business_id', null).then(setCloudBusinessId);
    void getSetting<string | null>('cloud_member_sync_result', null).then(setMemberSyncResult);
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession));
    return () => data.subscription.unsubscribe();
  }, []);

  const loadCloudBusinesses = async () => {
    const { data, error } = await supabase.from('cloud_businesses').select('id,name').order('created_at');
    if (error) throw error;
    const list = (data ?? []) as CloudBusiness[];
    setCloudBusinesses(list);
    const storedId = await getSetting<string | null>('supabase_business_id', null);
    if (storedId && !list.some((item) => item.id === storedId)) {
      setCloudBusinessId(null);
      await setSetting('supabase_business_id', null);
    } else {
      setCloudBusinessId(storedId);
    }
    return list;
  };

  useEffect(() => {
    if (!session || !isSupabaseConfigured()) return;
    void loadCloudBusinesses().catch((error: unknown) => setCloudError(error instanceof Error ? error.message : 'Could not load cloud businesses.'));
  }, [session]);

  const save = async () => {
    const current = await getSyncSettings();
    await setSetting(SETTING_KEYS.SYNC, { ...current, publicBaseUrl: form.publicBaseUrl?.trim().replace(/\/$/, '') || null });
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const syncNow = () => {
    if (blockReason) {
      setBlockNote(blockReason);
      return;
    }
    setBlockNote(null);
    // The upload links or creates the cloud workspace on its own, so one tap is enough.
    void sync.sync().then(() => {
      void queryClient.invalidateQueries({ queryKey: ['syncQueue'] });
      void getSetting<string | null>('supabase_business_id', null).then(setCloudBusinessId);
    void getSetting<string | null>('cloud_member_sync_result', null).then(setMemberSyncResult);
    });
  };

  const createCloudBusiness = async () => {
    if (!business.data || busy) return;
    setBusy(true);
    setCloudError(null);
    setCloudMessage(null);
    try {
      const { data, error } = await supabase.rpc('create_cloud_business', { business_name: business.data.cart_name || business.data.name });
      if (error) throw error;
      await setSetting('supabase_business_id', data);
      setCloudBusinessId(data);
      await loadCloudBusinesses();
      setCloudMessage('Cloud workspace created and linked to this device.');
    } catch (e) {
      setCloudError(e instanceof Error ? e.message : 'Could not create the cloud workspace.');
    } finally {
      setBusy(false);
    }
  };

  const selectCloudBusiness = async (id: string) => {
    await setSetting('supabase_business_id', id);
    setCloudBusinessId(id);
    setCloudMessage('Cloud workspace linked to this device.');
  };

  const signOutCloud = async () => {
    await supabase.auth.signOut();
    setCloudBusinesses([]);
    setCloudBusinessId(null);
    await setSetting('supabase_business_id', null);
  };

  return (
    <Screen padded scroll>
      <Header title="Sync" subtitle="Cloud backup of local sales" onBack={() => router.back()} />

      <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg }}>
        <Card style={{ flex: 1 }}>
          <Txt variant="meta" tone="muted">WAITING</Txt>
          <Txt variant="h2">{sync.pending}</Txt>
        </Card>
        <Card style={{ flex: 1 }}>
          <Txt variant="meta" tone="muted">NEEDS RETRY</Txt>
          <Txt variant="h2">{sync.failed}</Txt>
        </Card>
      </View>

      <Card style={{ marginTop: spacing.sm }}>
        <Txt variant="small" tone="muted">
          Last successful sync: {sync.lastSyncAt ? prettyDateTime(sync.lastSyncAt) : 'never'}
        </Txt>
        {sync.lastError ? (
          <Txt variant="small" tone="error" style={{ marginTop: 4 }}>
            Last error: {sync.lastError}
          </Txt>
        ) : null}
        {sync.deferred ? (
          <Txt variant="small" tone="warning" style={{ marginTop: 4 }}>
The data changed during the upload. The next round sends the new data.
          </Txt>
        ) : null}
        <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md }}>
          <Button
            title={sync.syncing ? (sync.syncAgain ? 'Waiting…' : 'Syncing…') : 'Sync now'}
            icon="cloud-upload-outline"
            style={{ flex: 1 }}
            onPress={syncNow}
          />
          <Button
            title="Retry failed"
            variant="outline"
            style={{ flex: 1 }}
            onPress={() => {
              if (blockReason) {
                setBlockNote(blockReason);
                return;
              }
              setBlockNote(null);
              void resetFailedBackoff().then(() => sync.sync()).then(() => { void queryClient.invalidateQueries({ queryKey: ['syncQueue'] }); });
            }}
          />
        </View>
        {blockReason ? (
          <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm }}>
            <Ionicons name="information-circle-outline" size={16} color={colors.textSecondary} style={{ marginTop: 1 }} />
            <Txt variant="small" tone="muted" style={{ flex: 1 }}>To sync: {blockReason}</Txt>
          </View>
        ) : null}
        {blockNote ? (
          <Txt variant="small" tone="warning" style={{ marginTop: spacing.sm }}>
            Not synced. {blockNote}
          </Txt>
        ) : null}
        <Txt variant="small" tone="muted" style={{ marginTop: spacing.sm }}>
          The first sync links the cloud workspace by itself. It creates one for the owner when none exists.
        </Txt>
        <Txt variant="small" tone="muted" style={{ marginTop: 4 }}>
Auto sync runs all day. The owner and manager phones sync every 12 seconds, and the waiter and kitchen phones every 6 seconds. Each round sends this phone's new data up and brings the other phones' data down. Each round is skipped when nothing changed, so it stays light. Offline, the phone keeps working and sends the data when the connection comes back. Auto and manual sync never run together. If you tap Sync now during a sync, it waits and then runs once more.
        </Txt>
        <Txt variant="small" tone="muted" style={{ marginTop: 4 }}>
Sales stay on SQLite for rush-hour speed. Each round sends only the rows that changed on this phone, and reads the new rows of the other phones. The kitchen sees a new order in about a second. If the shared cloud table is not set up yet, the older full snapshot is used instead.
        </Txt>
      </Card>

      <SectionTitle title="Cloud account" />
      <Card>
        {actor?.role !== 'admin' ? (
          <Txt variant="small" tone="muted">The owner manages the cloud account and business workspace. This device keeps its existing secure link for idle sync.</Txt>
        ) : !isSupabaseConfigured() ? (
          <Txt variant="small" tone="warning">Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY in the app environment, then rebuild. Never put a service-role key in the mobile app.</Txt>
        ) : session ? (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm }}>
              <View style={{ flex: 1 }}>
                <Txt variant="smallStrong">{session.user.email}</Txt>
                <Txt variant="small" tone="muted">Signed in with Supabase</Txt>
              </View>
              <Button title="Sign out" size="sm" variant="outline" full={false} onPress={() => void signOutCloud()} />
            </View>
            {secureStorageAvailable === false ? (
              <Txt variant="small" tone="warning" style={{ marginTop: spacing.sm }}>
                This build does not include SecureStore. The cloud session lasts only until the app closes. Rebuild and reinstall the Android app to keep it.
              </Txt>
            ) : null}
            <SectionTitle title="Business workspace" />
            {cloudBusinesses.length ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                {cloudBusinesses.map((item) => <Chip key={item.id} label={item.name} active={cloudBusinessId === item.id} onPress={() => void selectCloudBusiness(item.id)} />)}
              </View>
            ) : (
              <Txt variant="small" tone="muted">No cloud workspace is linked to this account yet.</Txt>
            )}
            {!cloudBusinessId ? <Button title="Create workspace for this business" icon="business-outline" style={{ marginTop: spacing.md }} loading={busy} onPress={() => void createCloudBusiness()} /> : null}
            {actor?.role === 'admin' ? (
              <Button
                title="Add managers to cloud workspace"
                icon="people-outline"
                variant="outline"
                style={{ marginTop: spacing.md }}
                loading={memberSyncBusy}
                onPress={async () => {
                  setMemberSyncBusy(true);
                  setCloudError(null);
                  try {
                    const result = await syncCloudMembers();
                    setMemberSyncResult(result);
                    setCloudMessage('Manager sync finished. See the result below.');
                  } catch (e) {
                    setCloudError(e instanceof Error ? e.message : 'Could not add managers.');
                  } finally {
                    setMemberSyncBusy(false);
                  }
                }}
              />
            ) : null}
            {memberSyncResult ? (
              <Txt variant="small" tone="muted" style={{ marginTop: spacing.sm }}>
                {memberSyncResult}
              </Txt>
            ) : null}
          </>
        ) : (
          <>
            <Txt variant="small" tone="muted">
              This device is signed in offline. Sign out, then log in again with the owner email and password to connect the cloud backup.
            </Txt>
            {secureStorageAvailable === false ? (
              <Txt variant="small" tone="warning" style={{ marginTop: spacing.sm }}>
                This build does not include SecureStore. The cloud session lasts only until the app closes. Rebuild and reinstall the Android app to keep it.
              </Txt>
            ) : null}
          </>
        )}
        {cloudError ? <Txt variant="small" tone="error" style={{ marginTop: spacing.sm }}>{cloudError}</Txt> : null}
        {cloudMessage ? <Txt variant="small" tone="success" style={{ marginTop: spacing.sm }}>{cloudMessage}</Txt> : null}
      </Card>

      <SectionTitle title="Cloud check" />
      <Card>
        <Txt variant="small" tone="muted">
          This reads the cloud and says how many rows of each kind this phone and the cloud hold. A waiter order must show in the cloud before the kitchen can see it.
        </Txt>
        <Button
          title="Check now"
          icon="cloud-done-outline"
          variant="outline"
          style={{ marginTop: spacing.sm }}
          loading={checkBusy}
          onPress={() => void startCheck()}
        />
        <Button
          title="Send all rows again"
          icon="cloud-upload-outline"
          variant="outline"
          style={{ marginTop: spacing.sm }}
          onPress={() => void resendAll()}
        />
        {check ? (
          <View style={{ marginTop: spacing.sm, gap: 2 }}>
            <Txt variant="small" tone="muted">
              {check.signedIn ? `Signed in as ${check.email ?? 'an account'}` : 'Not signed in to the cloud'}
            </Txt>
            <Txt variant="small" tone="muted">
              Workspace: {check.workspaceId ? check.workspaceId.slice(0, 8) + '…' : 'none'} · your place: {check.membership}
            </Txt>
            <Txt variant="small" tone="muted">
              Orders on this phone: {check.phoneOrders} · bill lines on this phone: {check.phoneItems}
            </Txt>
            {check.tables.map((row) => (
              <Txt key={row.table} variant="small" tone="muted">
                Cloud {row.table}: {row.cloud}
              </Txt>
            ))}
            {check.problem ? (
              <Txt variant="small" tone="error" style={{ marginTop: 4 }}>
                {check.problem}
              </Txt>
            ) : (
              <Txt variant="small" tone="success" style={{ marginTop: 4 }}>
                The cloud answered. Compare these numbers with the other phone.
              </Txt>
            )}
          </View>
        ) : null}
      </Card>

      <SectionTitle title="Shared menu and settings" />
      <Card>
        <Txt variant="small" tone="muted">
          Copy the UPI IDs, the receipt text, the shop details, the GST settings and the whole menu from the cloud to this phone. Orders and logins stay on this phone.
        </Txt>
        <Button
          title={pullBusy ? 'Getting data…' : 'Get menu and settings from cloud'}
          icon="cloud-download-outline"
          style={{ marginTop: spacing.md }}
          loading={pullBusy}
          disabled={pullBusy}
          onPress={() => {
            if (blockReason) {
              setBlockNote(blockReason);
              return;
            }
            setPullBusy(true);
            setPullMessage(null);
            void pullSharedData()
              .then(async (result) => {
                setPullMessage(
                  result.rows
                    ? `Done. ${result.rows} new rows came from the cloud. This phone now shows the same data.`
                    : 'Done. The cloud has nothing new since the last sync. This phone is up to date.',
                );
                await queryClient.invalidateQueries();
              })
              .catch((e: unknown) =>
                setPullMessage(readableSyncError(e instanceof Error ? e.message : 'Could not get the settings.')),
              )
              .finally(() => setPullBusy(false));
          }}
        />
        {pullMessage ? (
          <Txt variant="small" tone="muted" style={{ marginTop: spacing.sm }}>
            {pullMessage}
          </Txt>
        ) : null}
      </Card>

      <SectionTitle title="Public order page" />
      <Card>
        <Field label="Public order page URL" value={form.publicBaseUrl ?? ''} onChangeText={(value) => setForm({ ...form, publicBaseUrl: value })} autoCapitalize="none" placeholder="https://orders.yourname.workers.dev" hint="Used for order-view QR codes. It is separate from Supabase data backups." />
        <Button title="Save URL" onPress={() => void save()} />
        {saved ? <Txt variant="small" tone="success" style={{ marginTop: spacing.sm }}>Saved.</Txt> : null}
      </Card>

      <SectionTitle title="Sync queue" action={<Txt variant="small" tone="muted">Latest 30</Txt>} />
      <Card padded={false}>
        <View style={{ paddingHorizontal: spacing.lg }}>
          {(queue.data ?? []).map((entry) => (
            <View key={entry.id} style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Txt variant="smallStrong">{entry.entity_type} · {entry.op}</Txt>
                <Txt variant="small" tone={entry.last_error ? 'error' : 'muted'}>
                  {entry.attempts ? `${entry.attempts} tries` : 'queued'}
                </Txt>
              </View>
              <Txt variant="small" tone="muted" numberOfLines={1}>
                {entry.entity_id}
              </Txt>
              {entry.last_error ? <Txt variant="small" tone="error" numberOfLines={2}>{entry.last_error}</Txt> : null}
            </View>
          ))}
          {!queue.data?.length ? <Txt variant="small" tone="muted" style={{ paddingVertical: spacing.md }}>No queued changes. Complete a Supabase snapshot from above when the order queue is clear.</Txt> : null}
        </View>
      </Card>
      <View style={{ height: spacing.xxl }} />
    </Screen>
  );
}
