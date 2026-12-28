import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { Badge, Button, Card, EmptyState, Field, Header, Screen, SectionTitle, Sheet, Skeleton, Txt } from '@/components/ui';
import { FadeIn } from '@/components/motion';
import {
  changePassword,
  changeRole,
  cloudStaffRoles,
  createUser,
  deleteUser,
  listUsers,
  setRoleForEmail,
  type PublicUser,
} from '@/data/auth';
import { getBusiness } from '@/data/settings';
import { roleLabel, STAFF_ROLES, type StaffRole } from '@/lib/roles';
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
  const [role, setRole] = useState<StaffRole>('manager');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [roleFor, setRoleFor] = useState<PublicUser | null>(null);
  const [newRole, setNewRole] = useState<StaffRole>('waiter');
  const [roleEmail, setRoleEmail] = useState('');
  const [rolePick, setRolePick] = useState<StaffRole>('waiter');
  const [roleBusy, setRoleBusy] = useState(false);
  const [roleNote, setRoleNote] = useState<string | null>(null);
  const [roleProblem, setRoleProblem] = useState<string | null>(null);

  const cloudRoles = useQuery({ queryKey: ['cloudStaffRoles'], queryFn: cloudStaffRoles, enabled: isAdmin });

  /** Gives a role to an email that already has a cloud login. */
  const saveEmailRole = async () => {
    if (roleBusy) return;
    if (!roleEmail.trim()) {
      setRoleProblem('Enter the email address first.');
      return;
    }
    setRoleBusy(true);
    setRoleNote(null);
    setRoleProblem(null);
    try {
      await setRoleForEmail(roleEmail, rolePick);
      setRoleNote(`${roleEmail.trim().toLowerCase()} will open the ${roleLabel(rolePick).toLowerCase()} screen on every phone.`);
      setRoleEmail('');
      await queryClient.invalidateQueries({ queryKey: ['cloudStaffRoles'] });
      await queryClient.invalidateQueries({ queryKey: ['users'] });
    } catch (e) {
      setRoleProblem(e instanceof Error ? e.message : 'Could not save the role.');
    } finally {
      setRoleBusy(false);
    }
  };

  const remove = (user: PublicUser) => {
    Alert.alert('Delete staff', `Delete ${user.name}? Their login is removed from this device and from the cloud workspace. This cannot be undone.`, [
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
            setError(e instanceof Error ? e.message : 'Could not delete the staff login.');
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
        role,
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
      setError(e instanceof Error ? e.message : 'Could not add the staff login.');
    } finally {
      setBusy(false);
    }
  };

  const saveRole = async () => {
    if (!roleFor || busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    setWarning(null);
    try {
      const result = await changeRole(roleFor.id, newRole);
      setNotice(`${roleFor.name} is now a ${roleLabel(newRole).toLowerCase()} on every phone.`);
      setWarning(result.warning);
      setRoleFor(null);
      await queryClient.invalidateQueries({ queryKey: ['users'] });
      await queryClient.invalidateQueries({ queryKey: ['cloudStaffRoles'] });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not change the role.');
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
      <Header title="Staff" subtitle="Add manager, waiter and kitchen logins" onBack={() => router.back()} />

      {isAdmin ? (
        <View style={{ marginBottom: spacing.md }}>
          <Button
            title="Add staff login"
            icon="add"
            onPress={() => {
              setName('');
              setRole('manager');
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

      {isAdmin ? (
        <Card style={{ marginBottom: spacing.md }}>
          <Txt variant="bodyStrong">Role for an email</Txt>
          <Txt variant="small" tone="muted" style={{ marginTop: 2, marginBottom: spacing.sm }}>
            Give a role to an email that already has a login. The person then opens that screen on every phone. No cart row is needed.
          </Txt>
          <Field
            label="Email"
            value={roleEmail}
            onChangeText={(value) => {
              setRoleEmail(value);
              setRoleProblem(null);
              setRoleNote(null);
            }}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="name@example.com"
          />
          <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.sm }}>
            {STAFF_ROLES.map((option) => {
              const active = rolePick === option.value;
              return (
                <Pressable
                  key={option.value}
                  onPress={() => setRolePick(option.value)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  style={{
                    flex: 1,
                    paddingVertical: spacing.sm,
                    borderRadius: radius.md,
                    borderWidth: 1,
                    borderColor: active ? colors.text : colors.border,
                    backgroundColor: active ? colors.bgSecondary : colors.card,
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ fontFamily: font.semibold, fontSize: 12, color: colors.text }}>{option.label}</Text>
                </Pressable>
              );
            })}
          </View>
          <Button title="Save role" icon="checkmark" onPress={() => void saveEmailRole()} loading={roleBusy} />
          {roleNote ? (
            <Txt variant="small" tone="success" style={{ marginTop: spacing.sm }}>
              {roleNote}
            </Txt>
          ) : null}
          {roleProblem ? (
            <Txt variant="small" tone="error" style={{ marginTop: spacing.sm }}>
              {roleProblem}
            </Txt>
          ) : null}
        </Card>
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
        <EmptyState icon="people-outline" title="No staff yet" message="Add a manager for the full dashboard, a waiter for orders and serving, or a kitchen login for the item list." />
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
                  <Txt variant="small" tone="muted">
                    {user.role === 'admin' ? 'Owner · full access' : roleLabel(user.role)}
                  </Txt>
                  {user.email && cloudRoles.data?.[user.email.toLowerCase()] && cloudRoles.data[user.email.toLowerCase()] !== user.role ? (
                    <Txt variant="small" tone="warning">
                      On the cloud: {roleLabel(cloudRoles.data[user.email.toLowerCase()])}
                    </Txt>
                  ) : null}
                </View>
                <Badge label={roleLabel(user.role)} tone={user.role === 'admin' ? 'brand' : 'neutral'} size="sm" />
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
                    <Pressable
                      onPress={() => {
                        setError(null);
                        setNewRole(user.role);
                        setRoleFor(user);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`Change the role of ${user.name}`}
                      hitSlop={6}
                    >
                      <Txt variant="smallStrong" tone="brand">Change role</Txt>
                    </Pressable>
                  ) : null}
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
          Only the owner can add staff or change passwords.
        </Txt>
      ) : null}

      <Sheet visible={addOpen} onClose={() => setAddOpen(false)} title="Add staff login" tall footer={<Button title="Add staff login" onPress={() => void save()} loading={busy} />}>
        <Field label="Name" value={name} onChangeText={setName} placeholder="Staff name" />
        <Txt variant="smallStrong" style={{ marginBottom: spacing.xs }}>Role</Txt>
        <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md }}>
          {STAFF_ROLES.map((option) => {
            const active = role === option.value;
            return (
              <Pressable
                key={option.value}
                onPress={() => setRole(option.value)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={{
                  flex: 1,
                  paddingVertical: spacing.sm,
                  paddingHorizontal: spacing.xs,
                  borderRadius: radius.md,
                  borderWidth: 1,
                  borderColor: active ? colors.text : colors.border,
                  backgroundColor: active ? colors.bgSecondary : colors.card,
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontFamily: font.semibold, fontSize: 12, color: colors.text }}>{option.label}</Text>
              </Pressable>
            );
          })}
        </View>
        <Txt variant="small" tone="muted" style={{ marginBottom: spacing.md }}>
          {STAFF_ROLES.find((option) => option.value === role)?.hint}. The login opens only that dashboard.
        </Txt>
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
          The app also creates a Supabase account and sends a verification email. The person must open that link before the first sign-in on their phone.
        </Txt>
      </Sheet>

      <Sheet
        visible={!!roleFor}
        onClose={() => setRoleFor(null)}
        title={`Role for ${roleFor?.name ?? ''}`}
        footer={<Button title="Save role" onPress={() => void saveRole()} loading={busy} />}
      >
        <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md }}>
          {STAFF_ROLES.map((option) => {
            const active = newRole === option.value;
            return (
              <Pressable
                key={option.value}
                onPress={() => setNewRole(option.value)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                style={{
                  flex: 1,
                  paddingVertical: spacing.sm,
                  paddingHorizontal: spacing.xs,
                  borderRadius: radius.md,
                  borderWidth: 1,
                  borderColor: active ? colors.text : colors.border,
                  backgroundColor: active ? colors.bgSecondary : colors.card,
                  alignItems: 'center',
                }}
              >
                <Text style={{ fontFamily: font.semibold, fontSize: 12, color: colors.text }}>{option.label}</Text>
              </Pressable>
            );
          })}
        </View>
        <Txt variant="small" tone="muted">
          {STAFF_ROLES.find((option) => option.value === newRole)?.hint}. The person's phone opens that dashboard at once.
        </Txt>
        {error ? <Txt variant="small" tone="error">{error}</Txt> : null}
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
