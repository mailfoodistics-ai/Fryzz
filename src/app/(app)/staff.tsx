import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { Badge, Button, Card, EmptyState, Field, Header, Screen, SectionTitle, Sheet, Skeleton, Txt } from '@/components/ui';
import { FadeIn } from '@/components/motion';
import { changePassword, createUser, deleteUser, listUsers, type PublicUser } from '@/data/auth';
import { getBusiness } from '@/data/settings';
import { useAuth } from '@/state/auth';
import { useTheme } from '@/theme/ThemeContext';
import { font, radius, spacing } from '@/theme/tokens';

export default function StaffScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const queryClient = useQueryClient();
  const actor = useAuth((state) => state.user);
  const isAdmin = actor?.role === 'admin';

  const users = useQuery({ queryKey: ['users'], queryFn: listUsers });
  const business = useQuery({ queryKey: ['business'], queryFn: getBusiness });

  const [addOpen, setAddOpen] = useState(false);
  const [passwordFor, setPasswordFor] = useState<PublicUser | null>(null);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const remove = (user: PublicUser) => {
    Alert.alert('Delete manager', `Delete ${user.name}? Their login is removed from this device and from the cloud workspace. This cannot be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setDeletingId(user.id);
          setError(null);
          setNotice(null);
          setWarning(null);
          try {
            const result = await deleteUser(user.id);
            setNotice(`${user.name} was deleted.`);
            setWarning(result.warning);
            await queryClient.invalidateQueries({ queryKey: ['users'] });
          } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not delete the manager.');
          } finally {
            setDeletingId(null);
          }
        },
      },
    ]);
  };

  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    setWarning(null);
    try {
      if (!business.data) throw new Error('Create the cart first.');
      if (!name.trim()) throw new Error('Enter a name.');
      const result = await createUser({
        businessId: business.data.id,
        name: name.trim(),
        email,
        password,
        role: 'manager',
        signUpCloud: true,
      });
      setName('');
      setEmail('');
      setPassword('');
      setAddOpen(false);
      setNotice(result.notice);
      setWarning(result.warning);
      await queryClient.invalidateQueries({ queryKey: ['users'] });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add the manager.');
    } finally {
      setBusy(false);
    }
  };

  const savePassword = async () => {
    if (!passwordFor || busy) return;
    setBusy(true);
    setError(null);
    try {
      await changePassword(passwordFor.id, password);
      setPassword('');
      setPasswordFor(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not change the password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen padded scroll>
      <Header title="Managers" subtitle="Add manager logins with email and password" onBack={() => router.back()} />

      {isAdmin ? (
        <View style={{ marginBottom: spacing.md }}>
          <Button
            title="Add manager"
            icon="add"
            onPress={() => {
              setName('');
              setEmail('');
              setPassword('');
              setError(null);
              setNotice(null);
              setWarning(null);
              setAddOpen(true);
            }}
          />
        </View>
      ) : null}

      {notice ? (
        <Txt variant="small" tone="success" style={{ marginBottom: spacing.sm }}>
          {notice}
        </Txt>
      ) : null}
      {warning ? (
        <Txt variant="small" tone="warning" style={{ marginBottom: spacing.sm }}>
          {warning}
        </Txt>
      ) : null}

      <SectionTitle title="Accounts" />
      {users.isLoading ? (
        <Card style={{ gap: spacing.sm }}>
          <Skeleton height={42} width={42} radius={999} />
          <Skeleton height={14} width="55%" />
          <Skeleton height={11} width="70%" />
        </Card>
      ) : null}
      {!users.isLoading && !(users.data ?? []).filter((user) => isAdmin || user.role !== 'admin').length ? (
        <EmptyState icon="people-outline" title="No managers yet" message="Add a manager to let them bill, take UPI and track stock." />
      ) : null}
      <View style={{ gap: spacing.sm }}>
        {(users.data ?? [])
          .filter((user) => isAdmin || user.role !== 'admin')
          .map((user, index) => (
            <FadeIn key={user.id} delay={index * 50}>
            <Card>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                <View style={{ width: 42, height: 42, borderRadius: radius.pill, backgroundColor: colors.bgSecondary, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ fontFamily: font.bold, fontSize: 16, color: colors.text }}>{user.name.slice(0, 1).toUpperCase()}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Txt variant="bodyStrong">{user.name}</Txt>
                  <Txt variant="small" tone="muted">{user.email ?? 'No email'}</Txt>
                  <Txt variant="small" tone="muted">{user.role === 'admin' ? 'Owner · full access' : 'Manager'}</Txt>
                </View>
                <Badge label={user.role === 'admin' ? 'Owner' : 'Manager'} tone={user.role === 'admin' ? 'brand' : 'neutral'} size="sm" />
              </View>
              {isAdmin ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.lg, marginTop: spacing.sm }}>
                  <Pressable
                    onPress={() => {
                      setPassword('');
                      setError(null);
                      setPasswordFor(user);
                    }}
                    accessibilityRole="button"
                    hitSlop={6}
                  >
                    <Txt variant="smallStrong" tone="brand">Change password</Txt>
                  </Pressable>
                  {user.role !== 'admin' ? (
                    <Pressable onPress={() => remove(user)} accessibilityRole="button" accessibilityLabel={`Delete ${user.name}`} hitSlop={6} disabled={deletingId === user.id}>
                      <Txt variant="smallStrong" tone="error">{deletingId === user.id ? 'Deleting…' : 'Delete'}</Txt>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}
            </Card>
            </FadeIn>
          ))}
      </View>

      {!isAdmin ? (
        <Txt variant="small" tone="muted" style={{ marginTop: spacing.md }}>
          Only the owner can add managers or change passwords.
        </Txt>
      ) : null}

      <Sheet visible={addOpen} onClose={() => setAddOpen(false)} title="Add manager" footer={<Button title="Add manager" onPress={() => void save()} loading={busy} />}>
        <Field label="Name" value={name} onChangeText={setName} placeholder="Staff name" />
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
          placeholder="manager@example.com"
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
        {error ? <Txt variant="small" tone="error">{error}</Txt> : null}
        <Txt variant="small" tone="muted">
          The app also creates a Supabase account and sends a Gmail verification link. The manager must verify the email before the first cloud sign-in.
        </Txt>
      </Sheet>

      <Sheet visible={!!passwordFor} onClose={() => setPasswordFor(null)} title={`New password for ${passwordFor?.name ?? ''}`} footer={<Button title="Save password" onPress={() => void savePassword()} loading={busy} />}>
        <Field
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          placeholder="At least 6 characters"
          textContentType="newPassword"
        />
        {error ? <Txt variant="small" tone="error">{error}</Txt> : null}
      </Sheet>
    </Screen>
  );
}
