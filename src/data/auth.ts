import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { all, first, nowIso, run } from '@/db/client';
import { hashPin, randomSalt, uuid } from '@/lib/ids';
import { ADMIN_PERMISSIONS, KITCHEN_PERMISSIONS, MANAGER_PERMISSIONS, WAITER_PERMISSIONS } from '@/lib/permissions';
import { roleLabel, type StaffRole } from '@/lib/roles';
import { cloudSignUpAccount, isSupabaseConfigured, supabase } from '@/lib/supabase';
import { createBusiness, getBusiness, getSetting, requireBusiness, setSetting } from './settings';

export type UserRow = {
  id: string;
  business_id: string;
  name: string;
  email: string | null;
  phone: string | null;
  role: StaffRole;
  pin_hash: string;
  pin_salt: string;
  active: number;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
};

export type AuthUser = {
  id: string;
  name: string;
  email: string | null;
  role: StaffRole;
  businessId: string;
  permissions: string[];
};

export type PublicUser = Omit<UserRow, 'pin_hash' | 'pin_salt'>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function validateAccount(input: { email: string; password: string }): void {
  if (!EMAIL_RE.test(normalizeEmail(input.email))) throw new Error('Enter a valid email address.');
  if (input.password.length < 6) throw new Error('Password must be at least 6 characters.');
}

export async function listUsers(): Promise<PublicUser[]> {
  return all('SELECT id, business_id, name, email, phone, role, active, created_at, updated_at, last_login_at FROM users ORDER BY role DESC, created_at');
}

export async function countUsers(): Promise<number> {
  const row = await first<{ n: number }>('SELECT COUNT(*) AS n FROM users');
  return row?.n ?? 0;
}

/**
 * Adds a cloud account with this email to the owner's workspace. It makes the
 * workspace first when the owner has none, so a manager is never left out.
 */
async function linkCloudMember(email: string): Promise<string | null> {
  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) {
    return 'The owner is not signed in to the cloud on this phone. Log out, then log in again with the owner email and password.';
  }
  let businessId = await getSetting<string | null>('supabase_business_id', null);
  if (!businessId) {
    try {
      const { ensureCloudWorkspace } = await import('@/sync/supabaseSnapshot');
      businessId = await ensureCloudWorkspace(normalizeEmail(sessionData.session.user.email ?? ''));
    } catch (e) {
      return `The cloud workspace is not ready. ${e instanceof Error ? e.message : 'Try again.'}`;
    }
  }
  const { error } = await supabase.rpc('add_cloud_member_by_email', { target_business_id: businessId, member_email: email });
  if (error) return `The cloud did not add this manager. ${error.message}`;
  return null;
}

export type CreateUserResult = { id: string; notice: string | null; warning: string | null };

/**
 * Creates a local account row. The password is stored as a salted hash so the
 * device can log in offline. When Supabase is configured, the same email and
 * password also create a Supabase Auth account, and the owner's workspace
 * shares it. Supabase sends a verification email to the new manager.
 */
export async function createUser(input: {
  businessId: string;
  name: string;
  email: string;
  password: string;
  role: StaffRole;
  phone?: string | null;
  signUpCloud?: boolean;
}): Promise<CreateUserResult> {
  validateAccount({ email: input.email, password: input.password });
  const email = normalizeEmail(input.email);
  if (input.signUpCloud && !isSupabaseConfigured()) {
    throw new Error('The cloud login is not set up in this build. Install the newest FRYZ from the website.');
  }
  // Any row with this email blocks a second login, active or not.
  const existing = await first<{ id: string; name: string; role: StaffRole; active: number }>(
    'SELECT id, name, role, active FROM users WHERE lower(email) = ?',
    [email],
  );
  if (existing) {
    const who = `${existing.name} (${roleLabel(existing.role)}${existing.active ? '' : ', inactive'})`;
    throw new Error(
      `${email} already belongs to ${who} in this cart. Use a different email, or open that account in Staff and delete it first.`,
    );
  }

  let notice: string | null = null;
  let warning: string | null = null;

  if (input.signUpCloud && isSupabaseConfigured()) {
    // The confirmation email comes back to the login page of the app, so the
    // person sees "Email confirmed" right there.
    const { emailConfirmUrl } = await import('./emailConfirm');
    const cloud = await cloudSignUpAccount(email, input.password, emailConfirmUrl());
    notice = cloud.existing
      ? `Supabase already had an account for ${email}. The person must sign in with the password they used before.`
      : cloud.needsVerification
        ? `Supabase sent a verification email to ${email}. The manager must verify it before they can log in.`
        : `Supabase account created for ${email}.`;
    warning = await linkCloudMember(email);
  }

  const salt = randomSalt();
  const hash = await hashPin(input.password, salt);
  const id = uuid();
  const now = nowIso();
  try {
    await run(
      `INSERT INTO users (id, business_id, name, email, phone, role, pin_hash, pin_salt, active, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,1,?,?)`,
      [id, input.businessId, input.name, email, input.phone ?? null, input.role, hash, salt, now, now],
    );
  } catch (error) {
    const text = error instanceof Error ? error.message : '';
    if (/UNIQUE|constraint/i.test(text)) {
      throw new Error(`${email} is already in this cart. Open Staff to see who uses it, or use a different email.`);
    }
    throw error;
  }
  await run(
    `INSERT OR IGNORE INTO roles (id, business_id, name, is_system, created_at) VALUES (?,?,?,1,?)`,
    [uuid(), input.businessId, input.role, now],
  );

  // Put the new staff account into the cloud at once, so their phone can log
  // in with the right role without waiting for the next sync. Best effort: the
  // next sync covers a failure.
  if (input.signUpCloud) {
    void pushNewStaffRow(id);
  }

  return { id, notice, warning };
}

/** Sends one staff row up at once, with the role this phone chose. */
async function pushNewStaffRow(userId: string): Promise<void> {
  try {
    const { pushCloudRows } = await import('@/sync/cloudRows');
    await pushCloudRows([`users|${userId}`]);
    void pushCloudSnapshotSoon();
  } catch {
    // No internet. The next sync sends the row.
  }
}

/** Uploads a backup without blocking the screen. Errors stay quiet. */
async function pushCloudSnapshotSoon(): Promise<void> {
  try {
    const { uploadSupabaseSnapshot } = await import('@/sync/supabaseSnapshot');
    await uploadSupabaseSnapshot();
  } catch {
    // Open orders or no internet. The daily sync tries again.
  }
}

async function finishSignIn(user: UserRow): Promise<AuthUser> {
  await run('UPDATE users SET last_login_at = ? WHERE id = ?', [nowIso(), user.id]);
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    businessId: user.business_id,
    permissions: await effectivePermissions(user.id, user.role),
  };
}

/** The local cart account for an email, if this phone has one. */
async function findUserByEmail(email: string): Promise<UserRow | null> {
  return first<UserRow>('SELECT * FROM users WHERE lower(email) = ?', [email]);
}

/** Plain words for the common cloud sign-in errors. */
export function friendlyCloudError(message: string | null | undefined): string | null {
  const text = (message ?? '').trim();
  if (!text) return null;
  if (/email not confirmed|not confirmed/i.test(text)) {
    return 'Confirm your email first. Open the link Supabase sent you, then try again. Check the spam folder too.';
  }
  if (/invalid login credentials/i.test(text)) return 'Email or password is wrong.';
  if (/rate limit|too many/i.test(text)) return 'Too many tries. Wait a minute, then try again.';
  if (/network|fetch|timeout/i.test(text)) return 'The phone cannot reach the cloud. Check the internet and try again.';
  return text;
}

/** The cloud cart workspace and role of this signed-in account, if any. */
async function cloudMembershipForAccount(): Promise<{ businessId: string; role: 'admin' | 'manager' } | null> {
  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id;
  if (!userId) return null;
  const { data, error } = await supabase
    .from('cloud_business_members')
    .select('business_id,role')
    .eq('user_id', userId)
    .limit(5);
  if (error) return null;
  const rows = (data ?? []) as { business_id: string; role: string }[];
  if (!rows.length) return null;
  const saved = await getSetting<string | null>('supabase_business_id', null);
  const chosen = (saved && rows.find((row) => row.business_id === saved)) || rows[0];
  return { businessId: chosen.business_id, role: chosen.role === 'owner' ? 'admin' : 'manager' };
}

/**
 * The role that the owner set in the cart for this email.
 *
 * The cart is the truth. The cloud member table only knows owner and member,
 * so it cannot tell a waiter from a manager. This reads the shared cart row.
 */
async function cartRoleForEmail(email: string, businessId: string | null): Promise<StaffRole | null> {
  if (!businessId) return null;
  try {
    const { data, error } = await supabase
      .from('cloud_rows')
      .select('data')
      .eq('business_id', businessId)
      .eq('table_name', 'users')
      .eq('deleted', false);
    if (error) return null;
    for (const item of (data ?? []) as { data?: { email?: string | null; role?: string } }[]) {
      const row = item.data ?? {};
      if (!row.email) continue;
      if (normalizeEmail(String(row.email)) !== email) continue;
      const role = String(row.role ?? '');
      if (role === 'admin' || role === 'manager' || role === 'waiter' || role === 'kitchen') return role;
    }
  } catch {
    // Offline. The local row or the cloud member row decides.
  }
  return null;
}

/**
 * Adds a cloud account to this phone after the cart data came down. The cloud
 * already checked the password, so a manager can log in here without waiting
 * for the owner to upload a newer backup.
 *
 * The role comes from the cart, not from the cloud member row. A waiter that
 * the owner made stays a waiter on every phone.
 */
async function adoptCloudAccount(input: {
  email: string;
  password: string;
  name: string | null;
  role: 'admin' | 'manager';
  workspaceId: string;
}): Promise<UserRow | null> {
  let business = await getBusiness();
  // A new phone may have no cart data yet. Create a small local cart so the
  // person can still sign in. The owner syncs the real data later.
  if (!business) {
    await createBusiness({ name: 'FRYZ', cartName: 'FRYZ' });
    business = await getBusiness();
  }
  if (!business) return null;
  const salt = randomSalt();
  const hash = await hashPin(input.password, salt);
  const now = nowIso();
  const cartRole = await cartRoleForEmail(input.email, input.workspaceId);
  const existing = await findUserByEmail(input.email);
  // A staff account needs a cart row. Without one the cart does not know the
  // role, and a waiter would open the manager view by mistake. Stop here and
  // say what to do instead of opening the wrong dashboard.
  if (input.role !== 'admin' && !cartRole && !existing) {
    throw new Error(
      'The cart has no staff row for this email yet. Ask the owner to open Staff, find this email and press Save again. Then sign in here once more.',
    );
  }
  // Owner in the workspace is always the owner here. Every other account keeps
  // the role that the cart gives it, so a waiter never opens the manager view.
  const role: StaffRole = input.role === 'admin' ? 'admin' : (cartRole ?? existing?.role ?? input.role);
  if (existing) {
    await run('UPDATE users SET business_id = ?, role = ?, pin_hash = ?, pin_salt = ?, active = 1, updated_at = ? WHERE id = ?', [
      business.id,
      role,
      hash,
      salt,
      now,
      existing.id,
    ]);
  } else {
    const displayName = (input.name ?? '').trim() || input.email.split('@')[0];
    await run(
      `INSERT INTO users (id, business_id, name, email, phone, role, pin_hash, pin_salt, active, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,1,?,?)`,
      [uuid(), business.id, displayName, input.email, null, role, hash, salt, now, now],
    );
    await run(
      `INSERT OR IGNORE INTO roles (id, business_id, name, is_system, created_at) VALUES (?,?,?,1,?)`,
      [uuid(), business.id, role, now],
    );
  }
  return findUserByEmail(input.email);
}

/**
 * Signs in with email and password on the cloud only. The cloud account decides
 * the role: an owner in the workspace opens the owner view, a member opens the
 * manager view. This phone does not keep a separate login of its own.
 *
 * A phone with no cart first pulls the cloud backup. Then the account joins the
 * cart here. That way a manager can log in on any phone.
 */
export async function authenticateByEmail(emailInput: string, password: string): Promise<AuthUser> {
  const email = normalizeEmail(emailInput);
  if (!EMAIL_RE.test(email)) throw new Error('Enter a valid email address.');
  if (!isSupabaseConfigured()) {
    throw new Error('The cloud login is not set up in this build. Install the newest FRYZ from the website.');
  }

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error(friendlyCloudError(error.message) ?? 'Sign in failed.');

  const cloudEmail = normalizeEmail(data.user?.email ?? email);
  const cloudName = (data.user?.user_metadata?.full_name as string | undefined) ?? null;

  // The workspace member row gives both the cart and the role.
  let membership = await cloudMembershipForAccount();

  // The owner made the cart on this phone, but the cloud workspace is not made
  // yet. Make it now, so the first owner login is not refused.
  if (!membership) {
    const localUser = await findUserByEmail(cloudEmail);
    if (localUser?.role === 'admin' && localUser.active === 1 && (await getBusiness())) {
      const { ensureCloudWorkspace } = await import('@/sync/supabaseSnapshot');
      const workspaceId = await ensureCloudWorkspace(cloudEmail);
      membership = { businessId: workspaceId, role: 'admin' };
    }
  }

  if (!membership) {
    throw new Error(
      'The owner has not added this email to the cart cloud. Ask the owner to open Managers, open your account and tap Save again.',
    );
  }

  // A new phone has no shop row yet. Saving this link must never block login.
  try {
    await setSetting('supabase_business_id', membership.businessId);
  } catch (error) {
    console.warn('Cloud workspace link not saved yet:', error instanceof Error ? error.message : error);
  }

  // Empty phone: read the shared cloud copy first. If that table is not there
  // yet, download the newest cloud backup instead.
  let restoreProblem: string | null = null;
  const local = await first<{ n: number }>('SELECT COUNT(*) AS n FROM businesses');
  if ((local?.n ?? 0) === 0) {
    const { cloudRowsAvailable, restoreFromCloudRows, isCloudRowsMissing } = await import('@/sync/cloudRows');
    try {
      if (await cloudRowsAvailable()) {
        await restoreFromCloudRows(membership.businessId);
      } else {
        const { restoreLatestCloudSnapshot } = await import('@/sync/supabaseSnapshot');
        await restoreLatestCloudSnapshot();
      }
    } catch (e) {
      if (isCloudRowsMissing(e)) {
        try {
          const { restoreLatestCloudSnapshot } = await import('@/sync/supabaseSnapshot');
          await restoreLatestCloudSnapshot();
        } catch (fallbackError) {
          restoreProblem = fallbackError instanceof Error ? fallbackError.message : 'Try again.';
        }
      } else {
        restoreProblem = e instanceof Error ? e.message : 'Try again.';
      }
    }
  }

  const adopted = await adoptCloudAccount({
    email: cloudEmail,
    password,
    name: cloudName,
    role: membership.role,
    workspaceId: membership.businessId,
  });
  if (!adopted) {
    throw new Error(
      restoreProblem
        ? `The cloud cart data did not come down. ${restoreProblem}`
        : 'The cloud cart has no data yet. Ask the owner to open More > Sync and tap Sync now. Then log in again.',
    );
  }
  return finishSignIn(adopted);
}

export async function effectivePermissions(userId: string, role: StaffRole): Promise<string[]> {
  if (role === 'admin') return ADMIN_PERMISSIONS;
  if (role === 'waiter') return WAITER_PERMISSIONS;
  if (role === 'kitchen') return KITCHEN_PERMISSIONS;
  const overrides = await all<{ permission_key: string; allowed: number }>(
    'SELECT permission_key, allowed FROM permissions WHERE user_id = ?',
    [userId],
  );
  const map = new Map(overrides.map((row) => [row.permission_key, row.allowed === 1]));
  return MANAGER_PERMISSIONS.filter((key) => map.get(key) ?? true).concat(
    overrides.filter((row) => row.allowed === 1 && !MANAGER_PERMISSIONS.includes(row.permission_key)).map((row) => row.permission_key),
  );
}

export async function managerPermissionState(userId: string): Promise<Record<string, boolean>> {
  const overrides = await all<{ permission_key: string; allowed: number }>(
    'SELECT permission_key, allowed FROM permissions WHERE user_id = ?',
    [userId],
  );
  const state: Record<string, boolean> = {};
  for (const key of MANAGER_PERMISSIONS) state[key] = true;
  for (const row of overrides) state[row.permission_key] = row.allowed === 1;
  return state;
}

export async function setPermission(userId: string, key: string, allowed: boolean): Promise<void> {
  const business = await requireBusiness();
  await run(
    `INSERT INTO permissions (id, business_id, user_id, permission_key, allowed, updated_at)
     VALUES (?,?,?,?,?,?)
     ON CONFLICT(user_id, permission_key) DO UPDATE SET allowed=excluded.allowed, updated_at=excluded.updated_at`,
    [uuid(), business.id, userId, key, allowed ? 1 : 0, nowIso()],
  );
}

/**
 * Deletes an account from the local database, its permission overrides, and the
 * cloud workspace. The Supabase Auth account itself stays; only a server key can
 * delete it, and only the app's public key is present here.
 */
export async function deleteUser(userId: string): Promise<{ warning: string | null }> {
  const user = await first<UserRow>('SELECT * FROM users WHERE id = ?', [userId]);
  if (!user) throw new Error('Account not found.');
  if (user.role === 'admin') {
    const admins = await first<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1");
    if ((admins?.n ?? 0) <= 1) throw new Error('You cannot delete the only owner account.');
  }

  let warning: string | null = null;
  if (user.email && isSupabaseConfigured()) {
    try {
      const businessId = await getSetting<string | null>('supabase_business_id', null);
      const { data } = await supabase.auth.getSession();
      if (!businessId || !data.session) {
        warning = 'Cloud workspace not updated: the owner is not signed in to the cloud on this device.';
      } else {
        const { error } = await supabase.rpc('remove_cloud_member_by_email', {
          target_business_id: businessId,
          member_email: user.email,
        });
        if (error) warning = `Cloud workspace not updated: ${error.message}`;
      }
    } catch (e) {
      warning = `Cloud workspace not updated: ${e instanceof Error ? e.message : 'unknown error'}`;
    }
  }

  await run('DELETE FROM permissions WHERE user_id = ?', [userId]);
  await run('DELETE FROM users WHERE id = ?', [userId]);
  return { warning };
}

export async function changePassword(userId: string, password: string): Promise<void> {
  if (password.length < 6) throw new Error('Password must be at least 6 characters.');
  const salt = randomSalt();
  const hash = await hashPin(password, salt);
  await run('UPDATE users SET pin_hash=?, pin_salt=?, updated_at=? WHERE id=?', [hash, salt, nowIso(), userId]);
}

const SESSION_KEY = 'auth_session';

/** Saves the signed-in account so this phone stays logged in after a restart. */
export async function saveSession(user: AuthUser): Promise<void> {
  try {
    await setSetting(SESSION_KEY, user);
  } catch {
    // No business row yet. The next sign-in saves it.
  }
}

/** Reads the saved account. Returns null when it is gone or deactivated. */
export async function restoreSession(): Promise<AuthUser | null> {
  const saved = await getSetting<AuthUser | null>(SESSION_KEY, null);
  if (!saved?.id) return null;
  const user = await first<UserRow>('SELECT * FROM users WHERE id = ? AND active = 1', [saved.id]);
  if (!user) {
    await clearSession();
    return null;
  }

  // The cloud account decides who this phone is. When the saved account is a
  // different email than the cloud login, forget it. When the cloud role is
  // different, use the cloud role.
  if (isSupabaseConfigured()) {
    try {
      const { data } = await supabase.auth.getSession();
      const cloudEmail = data.session?.user?.email ? normalizeEmail(data.session.user.email) : null;
      if (cloudEmail && user.email && normalizeEmail(user.email) !== cloudEmail) {
        await clearSession();
        return null;
      }
      if (cloudEmail) {
        const membership = await cloudMembershipForAccount();
        // The cart role wins. The cloud member row only says owner or member,
        // so it can never turn a waiter into a manager. When the cart role did
        // not come down yet, this phone keeps the role it already has.
        const workspaceId = await getSetting<string | null>('supabase_business_id', null);
        const cartRole = await cartRoleForEmail(cloudEmail, workspaceId);
        const wanted: StaffRole = cartRole ?? (membership?.role === 'admin' ? 'admin' : user.role);
        if (wanted !== user.role) {
          await run('UPDATE users SET role = ?, updated_at = ? WHERE id = ?', [wanted, nowIso(), user.id]);
          user.role = wanted;
        }
      }
    } catch {
      // Offline. Keep the saved account for this open.
    }
  }

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    businessId: user.business_id,
    permissions: await effectivePermissions(user.id, user.role),
  };
}

/**
 * The owner changes the role of a staff account.
 *
 * The cart row is the one truth, so the new role goes up to the cloud and
 * every phone reads it. The owner row does not change here.
 *
 * The cloud row is read back after the push. The warning says the truth when
 * the cloud did not take the new role, so the owner is never left guessing.
 */
export async function changeRole(userId: string, role: StaffRole): Promise<{ warning: string | null }> {
  const user = await first<UserRow>('SELECT * FROM users WHERE id = ?', [userId]);
  if (!user) throw new Error('Account not found.');
  if (user.role === 'admin' || role === 'admin') {
    throw new Error('The owner role does not change here.');
  }
  const now = nowIso();
  await run('UPDATE users SET role = ?, updated_at = ? WHERE id = ?', [role, now, userId]);
  await run(
    'INSERT OR IGNORE INTO roles (id, business_id, name, is_system, created_at) VALUES (?,?,?,1,?)',
    [uuid(), user.business_id, role, now],
  );
  const businessId = await getSetting<string | null>('supabase_business_id', null);
  if (!businessId) {
    return { warning: 'The cloud workspace link is missing on this phone. Log out, then log in again with the owner email and password.' };
  }

  const { pushCloudRows, pullCloudRows } = await import('@/sync/cloudRows');
  const key = [`users|${userId}`];

  /** The role this email has in the cloud right now, or null when it is gone. */
  const cloudRoleOf = async (): Promise<{ role: string | null; problem: string | null }> => {
    const { data, error } = await supabase
      .from('cloud_rows')
      .select('data,deleted')
      .eq('business_id', businessId)
      .eq('table_name', 'users')
      .eq('row_id', userId)
      .maybeSingle();
    if (error) return { role: null, problem: error.message };
    if (!data || data.deleted === true) return { role: null, problem: null };
    return { role: String(((data.data ?? {}) as { role?: string }).role ?? ''), problem: null };
  };

  try {
    // The push carries this row even when this phone read the cloud a while
    // ago, so the owner's own change always goes up.
    await pushCloudRows(key);
    let answer = await cloudRoleOf();
    if (answer.problem) return { warning: `The cloud did not answer. Check the internet, then press Save role again. ${answer.problem}` };
    if (answer.role !== role) {
      // Read the cloud once, put the role back on this phone, then send it again.
      await pullCloudRows().catch(() => undefined);
      await run('UPDATE users SET role = ?, updated_at = ? WHERE id = ?', [role, nowIso(), userId]);
      await pushCloudRows(key);
      answer = await cloudRoleOf();
    }
    if (answer.problem) return { warning: `The cloud did not answer. Check the internet, then press Save role again. ${answer.problem}` };
    if (answer.role !== role) {
      return {
        warning:
          answer.role === null
            ? 'The cloud has no staff row for this email yet. Check the internet, then press Save role again.'
            : `The cloud still has the old role (${answer.role}). Check the internet, then press Save role again.`,
      };
    }
  } catch (e) {
    return { warning: `The new role is on this phone only. ${e instanceof Error ? e.message : 'The cloud did not answer.'}` };
  }
  return { warning: null };
}

/** Forgets the saved account on sign-out. */
export async function clearSession(): Promise<void> {
  try {
    await setSetting(SESSION_KEY, null);
  } catch {
    // Nothing to clear.
  }
}

export async function signOutCloud(): Promise<void> {
  if (isSupabaseConfigured()) {
    await supabase.auth.signOut();
  }
}

export type DeviceRow = {
  id: string;
  business_id: string;
  name: string;
  platform: string | null;
  model: string | null;
  last_sync_at: string | null;
  created_at: string;
};

export async function registerDevice(): Promise<DeviceRow> {
  const business = await requireBusiness();
  // Only the id saved on this phone names this phone. Another phone's device
  // row comes down in the shared data, and must not be taken over.
  const savedId = await getSetting<string | null>('device_id', null);
  if (savedId) {
    const saved = await first<DeviceRow>('SELECT * FROM devices WHERE id = ?', [savedId]);
    if (saved) return saved;
  }
  const deviceName = Constants.deviceName ?? `${Platform.OS === 'android' ? 'Android' : 'Device'}`;
  const id = uuid();
  await run('INSERT INTO devices (id, business_id, name, platform, model, created_at) VALUES (?,?,?,?,?,?)', [
    id,
    business.id,
    deviceName,
    Platform.OS,
    'local',
    nowIso(),
  ]);
  await setSetting('device_id', id);
  const slot = await nextDeviceSlot(business.id);
  await setSetting('device_slot', slot);
  return (await first<DeviceRow>('SELECT * FROM devices WHERE id = ?', [id]))!;
}

export async function getDeviceId(): Promise<string> {
  const stored = await getSetting<string | null>('device_id', null);
  if (stored) return stored;
  const device = await registerDevice();
  return device.id;
}

export async function getDeviceSlot(): Promise<number> {
  return getSetting<number>('device_slot', 0);
}

async function nextDeviceSlot(businessId: string): Promise<number> {
  const row = await first<{ n: number }>('SELECT COUNT(*) AS n FROM devices WHERE business_id = ?', [businessId]);
  return row?.n ?? 0;
}

export async function listDevices(): Promise<DeviceRow[]> {
  return all('SELECT * FROM devices ORDER BY created_at');
}
