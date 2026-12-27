/**
 * Who uses the app.
 * - owner and manager: the full cart dashboard.
 * - waiter: takes orders, prints tokens and bills, serves finished tokens.
 * - kitchen: makes the items, marks them done, which tells the waiter.
 */
export type StaffRole = 'admin' | 'manager' | 'waiter' | 'kitchen';

export const STAFF_ROLES: { value: StaffRole; label: string; hint: string }[] = [
  { value: 'manager', label: 'Manager', hint: 'Full cart dashboard' },
  { value: 'waiter', label: 'Waiter', hint: 'Takes orders, serves tokens' },
  { value: 'kitchen', label: 'Kitchen', hint: 'Makes the items' },
];

export function roleLabel(role: StaffRole): string {
  if (role === 'admin') return 'Owner';
  if (role === 'waiter') return 'Waiter';
  if (role === 'kitchen') return 'Kitchen';
  return 'Manager';
}

/** The first screen for each role. */
export function homeForRole(role: StaffRole): string {
  if (role === 'waiter') return '/(waiter)/tokens';
  if (role === 'kitchen') return '/(kitchen)/board';
  return '/(app)/home';
}

/** True for the two simple phones: waiter and kitchen. */
export function isStaffOnly(role: StaffRole): boolean {
  return role === 'waiter' || role === 'kitchen';
}

/** The kitchen phone needs the live sync the most. */
export function liveSyncMs(role: StaffRole | null | undefined): number {
  if (role === 'waiter' || role === 'kitchen') return 1500;
  // The owner reads finished data only, so a slower round keeps the cloud light.
  if (role === 'admin') return 20000;
  return 12000;
}
