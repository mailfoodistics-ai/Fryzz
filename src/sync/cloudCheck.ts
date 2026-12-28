import { first } from '@/db/client';
import { getSetting } from '@/data/settings';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';

/**
 * One look at the cloud: did this phone find the workspace, is this account in
 * it, and how many order rows are up there?
 *
 * The kitchen board shows a token only when the order row is on the kitchen
 * phone. These numbers say where the row stopped: on the waiter phone (cloud 0)
 * or on the way to the kitchen (cloud more than 0, kitchen 0).
 */

export type CloudCount = { table: string; cloud: number };

export type CloudCheck = {
  configured: boolean;
  signedIn: boolean;
  email: string | null;
  workspaceId: string | null;
  membership: 'owner' | 'member' | 'none' | 'unknown';
  tables: CloudCount[];
  phoneOrders: number;
  phoneItems: number;
  problem: string | null;
};

const WATCH = ['orders', 'order_items', 'users', 'menu_items'];

async function countOf(table: string, workspace: string): Promise<{ count: number; problem: string | null }> {
  const { count, error } = await supabase
    .from('cloud_rows')
    .select('row_id', { count: 'exact', head: true })
    .eq('business_id', workspace)
    .eq('table_name', table)
    .eq('deleted', false);
  if (error) return { count: 0, problem: error.message };
  return { count: count ?? 0, problem: null };
}

export async function runCloudCheck(): Promise<CloudCheck> {
  const empty: CloudCheck = {
    configured: isSupabaseConfigured(),
    signedIn: false,
    email: null,
    workspaceId: null,
    membership: 'unknown',
    tables: [],
    phoneOrders: 0,
    phoneItems: 0,
    problem: null,
  };
  if (!isSupabaseConfigured()) return { ...empty, problem: 'This build has no cloud login.' };

  const orders = await first<{ n: number }>('SELECT COUNT(*) AS n FROM orders');
  const items = await first<{ n: number }>('SELECT COUNT(*) AS n FROM order_items');
  const check: CloudCheck = { ...empty, phoneOrders: orders?.n ?? 0, phoneItems: items?.n ?? 0 };

  try {
    const { data: sessionData } = await supabase.auth.getSession();
    check.email = sessionData.session?.user?.email ?? null;
    check.signedIn = !!sessionData.session;
    if (!check.signedIn) return { ...check, problem: 'This phone is not signed in to the cloud. Log in again with the owner email.' };

    const saved = await getSetting<string | null>('supabase_business_id', null);
    const { data: memberRows, error: memberError } = await supabase
      .from('cloud_business_members')
      .select('business_id,role');
    if (memberError) return { ...check, problem: `The cloud did not answer: ${memberError.message}` };

    const rows = (memberRows ?? []) as { business_id: string; role: string }[];
    check.workspaceId = saved ?? rows[0]?.business_id ?? null;
    const mine = check.workspaceId ? rows.find((row) => row.business_id === check.workspaceId) : undefined;
    check.membership = mine ? (mine.role === 'owner' ? 'owner' : 'member') : 'none';

    if (!check.workspaceId) {
      return { ...check, problem: 'This phone has no cloud workspace yet. Open More, then Sync, and pick the workspace.' };
    }
    if (!mine) {
      return {
        ...check,
        problem: 'This account is not in the workspace that this phone writes to. Open More, then Sync, and pick the right workspace.',
      };
    }

    for (const table of WATCH) {
      const { count, problem } = await countOf(table, check.workspaceId);
      if (problem) return { ...check, problem: `The cloud did not answer: ${problem}` };
      check.tables.push({ table, cloud: count });
    }
  } catch (error) {
    return { ...check, problem: error instanceof Error ? error.message : 'The check failed.' };
  }
  return check;
}
