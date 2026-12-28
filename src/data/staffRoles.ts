import { getSetting } from '@/data/settings';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { StaffRole } from '@/lib/roles';

/**
 * The staff role of one email address, kept next to the login.
 *
 * The role is not part of the cart data. It sits in its own small cloud table,
 * so the owner can give a role to any email that already has a Supabase login.
 * One read gives the role at sign-in, and one write changes it for every phone.
 */

export const STAFF_ROLES_TABLE = 'cloud_staff_roles';

const KNOWN: StaffRole[] = ['admin', 'manager', 'waiter', 'kitchen'];

export function cleanEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isStaffRole(value: unknown): value is StaffRole {
  return typeof value === 'string' && (KNOWN as string[]).includes(value);
}

/** True when the cloud table is not made yet in this project. */
export function isRolesTableMissing(message: string | null | undefined): boolean {
  return /cloud_staff_roles|does not exist|schema cache|relation .* does not exist/i.test(message ?? '');
}

/** The cloud workspace this phone writes to. */
export async function roleWorkspaceId(): Promise<string | null> {
  const saved = await getSetting<string | null>('supabase_business_id', null);
  if (saved) return saved;
  const { data } = await supabase.from('cloud_business_members').select('business_id').limit(5);
  const id = ((data ?? [])[0] as { business_id?: string } | undefined)?.business_id ?? null;
  if (id) await setSettingSafe(id);
  return id;
}

async function setSettingSafe(id: string): Promise<void> {
  try {
    const { setSetting } = await import('@/data/settings');
    await setSetting('supabase_business_id', id);
  } catch {
    // No cart row yet. The next sign-in saves the link.
  }
}

/**
 * The role that the owner gave this email.
 * Returns null when there is no row, the table is missing, or the phone is
 * offline. The caller then keeps the role it already has.
 */
export async function readCloudRole(email: string, businessId?: string | null): Promise<StaffRole | null> {
  if (!isSupabaseConfigured()) return null;
  const wanted = cleanEmail(email);
  if (!wanted) return null;
  try {
    const workspace = businessId ?? (await roleWorkspaceId());
    if (!workspace) return null;
    const { data, error } = await supabase
      .from(STAFF_ROLES_TABLE)
      .select('email,role')
      .eq('business_id', workspace);
    if (error) return null;
    const rows = (data ?? []) as { email?: string; role?: string }[];
    const mine = rows.find((row) => cleanEmail(String(row.email ?? '')) === wanted);
    return isStaffRole(mine?.role) ? mine!.role : null;
  } catch {
    return null;
  }
}

/** Writes the role of this email for every phone. Throws with a clear message. */
export async function writeCloudRole(email: string, role: StaffRole, businessId?: string | null): Promise<void> {
  if (!isSupabaseConfigured()) throw new Error('The cloud login is not set up in this build.');
  const wanted = cleanEmail(email);
  if (!wanted) throw new Error('This account has no email, so it cannot get a cloud role.');
  const workspace = businessId ?? (await roleWorkspaceId());
  if (!workspace) throw new Error('The cloud workspace is not linked on this phone. Log out, then log in again with the owner email.');
  const { error } = await supabase
    .from(STAFF_ROLES_TABLE)
    .upsert({ business_id: workspace, email: wanted, role }, { onConflict: 'business_id,email' });
  if (error) {
    throw new Error(
      isRolesTableMissing(error.message)
        ? 'The cloud has no staff role table yet. Run supabase/migrations/20261228_staff_roles.sql once in the Supabase SQL editor.'
        : error.message,
    );
  }
}

/** Every role of this workspace, by email. An empty object when it fails. */
export async function listCloudRoles(businessId?: string | null): Promise<Record<string, StaffRole>> {
  const out: Record<string, StaffRole> = {};
  if (!isSupabaseConfigured()) return out;
  try {
    const workspace = businessId ?? (await roleWorkspaceId());
    if (!workspace) return out;
    const { data, error } = await supabase
      .from(STAFF_ROLES_TABLE)
      .select('email,role')
      .eq('business_id', workspace);
    if (error) return out;
    for (const row of (data ?? []) as { email?: string; role?: string }[]) {
      const email = cleanEmail(String(row.email ?? ''));
      if (email && isStaffRole(row.role)) out[email] = row.role;
    }
  } catch {
    return out;
  }
  return out;
}
