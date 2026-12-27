import { all, first, nowIso, run, transaction } from '@/db/client';
import { getSetting } from './settings';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { uuid } from '@/lib/ids';
import { logAudit } from './audit';
import type { AuthUser } from './auth';
import { closeOrder, getOrder, recordPayment, type Order } from './orders';
import { requireBusiness } from './settings';

/**
 * The live order flow between the waiter phone and the kitchen phone.
 *
 * 1. The waiter takes the order. It is open.
 * 2. The kitchen marks made quantities, one item at a time (2 of 5 fries).
 *    When every quantity is made, the token is ready.
 * 3. The waiter serves quantities, also partly (2 now, 3 later).
 * 4. The waiter bills the token when every quantity is served. People can still
 *    add items before the bill closes. Then the kitchen gets the new quantity.
 *
 * One small table holds the per-item counts. It carries updated_at, so the
 * newest kitchen tap wins on every phone after a sync.
 */

export type FlowItem = {
  id: string;
  name: string;
  qty: number;
  doneQty: number;
  servedQty: number;
  notes: string | null;
  variant: string | null;
};

export type FlowToken = {
  id: string;
  tokenNo: number;
  status: string;
  paymentStatus: string;
  totalPaise: number;
  paidPaise: number;
  createdAt: string;
  notes: string | null;
  items: FlowItem[];
  itemCount: number;
  totalQty: number;
  doneQty: number;
  servedQty: number;
  makeQty: number;
  serveQty: number;
  allDone: boolean;
  allServed: boolean;
};

export type ItemDemand = {
  name: string;
  qty: number;
  rows: { orderId: string; itemId: string; tokenNo: number; qty: number; notes: string | null }[];
};

type Row = {
  order_id: string;
  token_no: number;
  status: string;
  payment_status: string;
  total_paise: number;
  paid_paise: number;
  notes: string | null;
  created_at: string;
  item_id: string;
  name: string;
  qty: number;
  item_notes: string | null;
  variant_name: string | null;
  done_qty: number;
  served_qty: number;
};

async function tokensWhere(statuses: string[]): Promise<FlowToken[]> {
  return loadTokens(`o.status IN (${statuses.map(() => '?').join(',')})`, statuses);
}

/** One token with its item counts, for the waiter token page. */
export async function tokenById(orderId: string): Promise<FlowToken | null> {
  const cloud = await tokensFromCloud().catch(() => null);
  if (cloud) return cloud.find((t) => t.id === orderId) ?? null;
  const tokens = await loadTokens('o.id = ?', [orderId]);
  return tokens[0] ?? null;
}

async function loadTokens(where: string, params: (string | number)[]): Promise<FlowToken[]> {
  const rows = await all<Row>(
    `SELECT o.id AS order_id, o.token_no, o.status, o.payment_status, o.total_paise, o.paid_paise,
            o.notes, o.created_at,
            oi.id AS item_id, oi.name, oi.qty, oi.notes AS item_notes, oi.variant_name,
            COALESCE(s.done_qty, 0) AS done_qty, COALESCE(s.served_qty, 0) AS served_qty
     FROM orders o
     JOIN order_items oi ON oi.order_id = o.id AND oi.removed_at IS NULL
     LEFT JOIN kitchen_item_status s ON s.order_item_id = oi.id
     WHERE ${where}
     ORDER BY o.token_no ASC, oi.created_at ASC
     LIMIT 600`,
    params,
  );

  const map = new Map<string, FlowToken>();
  for (const row of rows) {
    const token = map.get(row.order_id) ?? {
      id: row.order_id,
      tokenNo: row.token_no,
      status: row.status,
      paymentStatus: row.payment_status,
      totalPaise: row.total_paise,
      paidPaise: row.paid_paise,
      createdAt: row.created_at,
      notes: row.notes,
      items: [],
      itemCount: 0,
      totalQty: 0,
      doneQty: 0,
      servedQty: 0,
      makeQty: 0,
      serveQty: 0,
      allDone: false,
      allServed: false,
    };
    const done = Math.max(0, Math.min(row.qty, row.done_qty));
    const served = Math.max(0, Math.min(done, row.served_qty));
    token.items.push({
      id: row.item_id,
      name: row.name,
      qty: row.qty,
      doneQty: done,
      servedQty: served,
      notes: row.item_notes,
      variant: row.variant_name,
    });
    token.itemCount += 1;
    token.totalQty += row.qty;
    token.doneQty += done;
    token.servedQty += served;
    token.makeQty += Math.max(0, row.qty - done);
    token.serveQty += Math.max(0, done - served);
    map.set(row.order_id, token);
  }
  for (const token of map.values()) {
    token.allDone = token.totalQty > 0 && token.doneQty >= token.totalQty;
    token.allServed = token.totalQty > 0 && token.servedQty >= token.totalQty;
  }
  return Array.from(map.values()).sort((a, b) => a.tokenNo - b.tokenNo);
}

const LIVE = ['open', 'preparing', 'ready'];

/** Every open token. The waiter adds items and the kitchen makes them. */
export async function liveTokens(): Promise<FlowToken[]> {
  const cloud = await tokensFromCloud().catch(() => null);
  if (cloud) return cloud;
  return tokensWhere(LIVE);
}

/** Work for the kitchen: orders that are not fully made yet. A token that the
 * waiter added items to comes back here, even when it was ready before. */
export async function kitchenBoard(): Promise<FlowToken[]> {
  // Try the cloud first. The kitchen then shows new orders even when the
  // local sync is broken or slow.
  const cloud = await tokensFromCloud().catch(() => null);
  if (cloud) return cloud.filter((token) => token.makeQty > 0);
  const tokens = await tokensWhere(LIVE);
  return tokens.filter((token) => token.makeQty > 0);
}

/**
 * Reads the kitchen board straight from Supabase, with no local database.
 *
 * This is the first slice of the move away from SQLite. The kitchen no longer
 * waits for the sync to copy rows into the phone.
 */
async function tokensFromCloud(): Promise<FlowToken[] | null> {
  if (!isSupabaseConfigured()) return null;
  const businessId = await getSetting<string | null>('supabase_business_id', null);
  if (!businessId) return null;

  const { data, error } = await supabase
    .from('cloud_rows')
    .select('table_name,row_id,data,deleted')
    .eq('business_id', businessId)
    .in('table_name', ['orders', 'order_items', 'kitchen_item_status'])
    .eq('deleted', false);
  if (error || !data) return null;

  const orders = new Map<string, Record<string, unknown>>();
  const itemsByOrder = new Map<string, Record<string, unknown>[]>();
  const statusByItem = new Map<string, Record<string, unknown>>();
  for (const row of data as { table_name: string; row_id: string; data: Record<string, unknown> }[]) {
    const d = row.data ?? {};
    if (row.table_name === 'orders') orders.set(String(d.id ?? row.row_id), d);
    else if (row.table_name === 'order_items') {
      const orderId = String(d.order_id ?? '');
      if (!orderId) continue;
      const list = itemsByOrder.get(orderId) ?? [];
      list.push(d);
      itemsByOrder.set(orderId, list);
    } else if (row.table_name === 'kitchen_item_status') {
      const itemId = String(d.order_item_id ?? '');
      if (itemId) statusByItem.set(itemId, d);
    }
  }

  const result: FlowToken[] = [];
  for (const order of orders.values()) {
    const status = String(order.status ?? '');
    if (!LIVE.includes(status)) continue;
    const orderId = String(order.id ?? '');
    const items = itemsByOrder.get(orderId) ?? [];
    const flowItems = items
      .filter((item) => item.removed_at == null)
      .map((item) => {
        const st = statusByItem.get(String(item.id ?? ''));
        const qty = Number(item.qty ?? 0);
        const done = Math.max(0, Math.min(qty, Number(st?.done_qty ?? 0)));
        const served = Math.max(0, Math.min(done, Number(st?.served_qty ?? 0)));
        return {
          id: String(item.id ?? ''),
          name: String(item.name ?? ''),
          qty,
          doneQty: done,
          servedQty: served,
          notes: (item.notes ?? null) as string | null,
          variant: (item.variant_name ?? null) as string | null,
        };
      });
    const totalQty = flowItems.reduce((s, i) => s + i.qty, 0);
    const doneQty = flowItems.reduce((s, i) => s + i.doneQty, 0);
    const servedQty = flowItems.reduce((s, i) => s + i.servedQty, 0);
    const makeQty = flowItems.reduce((s, i) => s + Math.max(0, i.qty - i.doneQty), 0);
    const serveQty = flowItems.reduce((s, i) => s + Math.max(0, i.doneQty - i.servedQty), 0);
    const token: FlowToken = {
      id: orderId,
      tokenNo: Number(order.token_no ?? 0),
      status,
      paymentStatus: String(order.payment_status ?? ''),
      totalPaise: Number(order.total_paise ?? 0),
      paidPaise: Number(order.paid_paise ?? 0),
      createdAt: String(order.created_at ?? ''),
      notes: (order.notes ?? null) as string | null,
      items: flowItems,
      itemCount: flowItems.length,
      totalQty,
      doneQty,
      servedQty,
      makeQty,
      serveQty,
      allDone: totalQty > 0 && doneQty >= totalQty,
      allServed: totalQty > 0 && servedQty >= totalQty,
    };
    result.push(token);
  }
  return result.sort((a, b) => a.tokenNo - b.tokenNo);
}

/** Tokens where everything is made. The waiter serves these. */
export async function serveTokens(): Promise<FlowToken[]> {
  const tokens = await liveTokens();
  return tokens.filter((token) => token.allDone && token.serveQty > 0);
}

/** Tokens where everything is served. The waiter bills these. */
export async function billTokens(): Promise<FlowToken[]> {
  const tokens = await liveTokens();
  return tokens.filter((token) => token.allServed);
}

/** What to make, grouped by item name, with each token that needs it. */
export async function kitchenDemand(): Promise<ItemDemand[]> {
  const tokens = await kitchenBoard();
  const map = new Map<string, ItemDemand>();
  for (const token of tokens) {
    for (const item of token.items) {
      const left = item.qty - item.doneQty;
      if (left <= 0) continue;
      const entry = map.get(item.name) ?? { name: item.name, qty: 0, rows: [] };
      entry.qty += left;
      entry.rows.push({ orderId: token.id, itemId: item.id, tokenNo: token.tokenNo, qty: left, notes: item.notes });
      map.set(item.name, entry);
    }
  }
  return Array.from(map.values()).sort((a, b) => b.qty - a.qty);
}

async function orderStatusFromItems(orderId: string): Promise<'open' | 'preparing' | 'ready'> {
  const counts = await first<{ total: number; done: number; served: number }>(
    `SELECT COALESCE(SUM(oi.qty), 0) AS total,
            COALESCE(SUM(MIN(oi.qty, COALESCE(s.done_qty, 0))), 0) AS done,
            COALESCE(SUM(MIN(oi.qty, COALESCE(s.served_qty, 0))), 0) AS served
     FROM order_items oi
     LEFT JOIN kitchen_item_status s ON s.order_item_id = oi.id
     WHERE oi.order_id = ? AND oi.removed_at IS NULL`,
    [orderId],
  );
  const total = counts?.total ?? 0;
  if (total > 0 && (counts?.done ?? 0) >= total) return 'ready';
  if ((counts?.done ?? 0) > 0) return 'preparing';
  return 'open';
}

/** Writes new made and served counts for one item, then moves the token status. */
async function writeCounts(
  itemId: string,
  wantDone: number,
  wantServed: number,
  actor: AuthUser,
  eventType: string,
): Promise<FlowToken | null> {
  const item = await first<{ id: string; order_id: string; name: string; qty: number }>(
    'SELECT id, order_id, name, qty FROM order_items WHERE id = ? AND removed_at IS NULL',
    [itemId],
  );
  if (!item) throw new Error('This item is not on the token.');
  const order = await first<{ status: string }>('SELECT status FROM orders WHERE id = ?', [item.order_id]);
  if (!order) throw new Error('Order not found.');
  if (!LIVE.includes(order.status)) throw new Error('This token is already billed.');

  const doneQty = Math.max(0, Math.min(item.qty, Math.floor(wantDone)));
  const servedQty = Math.max(0, Math.min(doneQty, Math.floor(wantServed)));

  await transaction(async () => {
    const business = await requireBusiness();
    const now = nowIso();
    await run(
      `INSERT INTO kitchen_item_status (id, business_id, order_id, order_item_id, status, done_qty, served_qty, updated_by, updated_at, sync_status)
       VALUES (?,?,?,?,?,?,?,?,?,'pending')
       ON CONFLICT(id) DO UPDATE SET
         done_qty = excluded.done_qty,
         served_qty = excluded.served_qty,
         status = excluded.status,
         updated_by = excluded.updated_by,
         updated_at = excluded.updated_at,
         sync_status = 'pending'`,
      [
        item.id,
        business.id,
        item.order_id,
        item.id,
        doneQty >= item.qty ? 'done' : 'pending',
        doneQty,
        servedQty,
        actor.id,
        now,
      ],
    );
    const status = await orderStatusFromItems(item.order_id);
    await run('UPDATE orders SET status = ?, updated_at = ?, version = version + 1 WHERE id = ?', [
      status,
      now,
      item.order_id,
    ]);
    await run('INSERT INTO order_events (id, order_id, type, data_json, actor_id, actor_name, created_at) VALUES (?,?,?,?,?,?,?)', [
      uuid(),
      item.order_id,
      eventType,
      JSON.stringify({ name: item.name, qty: item.qty, done: doneQty, served: servedQty }),
      actor.id,
      actor.name,
      now,
    ]);
  });
  const tokens = await tokensWhere(LIVE);
  return tokens.find((token) => token.id === item.order_id) ?? null;
}

async function currentCounts(itemId: string): Promise<{ qty: number; done: number; served: number }> {
  const row = await first<{ qty: number; done: number; served: number }>(
    `SELECT oi.qty, COALESCE(s.done_qty, 0) AS done, COALESCE(s.served_qty, 0) AS served
     FROM order_items oi LEFT JOIN kitchen_item_status s ON s.order_item_id = oi.id
     WHERE oi.id = ?`,
    [itemId],
  );
  if (!row) throw new Error('This item is not on the token.');
  return { qty: row.qty, done: row.done, served: row.served };
}

/** The kitchen made one more portion. */
export async function addMade(itemId: string, actor: AuthUser): Promise<FlowToken | null> {
  const now = await currentCounts(itemId);
  return writeCounts(itemId, now.done + 1, now.served, actor, 'kitchen:item_done');
}

/** The kitchen made everything left on this item. */
export async function finishItem(itemId: string, actor: AuthUser): Promise<FlowToken | null> {
  const now = await currentCounts(itemId);
  return writeCounts(itemId, now.qty, now.served, actor, 'kitchen:item_done');
}

/** The kitchen made everything on this token. */
export async function finishToken(orderId: string, actor: AuthUser): Promise<FlowToken | null> {
  const tokens = await kitchenBoard();
  const token = tokens.find((row) => row.id === orderId);
  if (!token) return null;
  for (const item of token.items) {
    if (item.doneQty >= item.qty) continue;
    await writeCounts(item.id, item.qty, item.servedQty, actor, 'kitchen:item_done');
  }
  const next = await tokensWhere(LIVE);
  return next.find((row) => row.id === orderId) ?? null;
}

/** The waiter served one more portion of this item. */
export async function addServed(itemId: string, actor: AuthUser): Promise<FlowToken | null> {
  const now = await currentCounts(itemId);
  if (now.served >= now.done) throw new Error('The kitchen has not made this one yet.');
  return writeCounts(itemId, now.done, now.served + 1, actor, 'waiter:item_served');
}

/** The waiter served everything made for this item. */
export async function finishServed(itemId: string, actor: AuthUser): Promise<FlowToken | null> {
  const now = await currentCounts(itemId);
  return writeCounts(itemId, now.done, now.done, actor, 'waiter:item_served');
}

/** The waiter hands over everything the kitchen made. Partial food is fine. */
export async function serveTokenItems(orderId: string, actor: AuthUser): Promise<FlowToken | null> {
  const tokens = await liveTokens();
  const token = tokens.find((row) => row.id === orderId);
  if (!token) return null;
  for (const item of token.items) {
    if (item.servedQty >= item.doneQty) continue;
    await writeCounts(item.id, item.doneQty, item.doneQty, actor, 'waiter:item_served');
  }
  const next = await tokensWhere(LIVE);
  return next.find((row) => row.id === orderId) ?? null;
}

/**
 * Bills a served token: takes the money and closes the bill.
 * After this the token cannot take more items.
 */
export async function billToken(
  orderId: string,
  payment: { method: 'cash' | 'upi' | 'card'; amountPaise: number } | null,
  actor: AuthUser,
): Promise<Order> {
  const order = await getOrder(orderId);
  if (!order) throw new Error('Order not found.');
  if (order.status === 'completed') throw new Error('This bill is already closed.');
  if (order.status === 'cancelled') throw new Error('This order is cancelled.');
  if (payment && payment.amountPaise > 0) {
    await recordPayment(orderId, { method: payment.method, amountPaise: payment.amountPaise }, actor);
  }
  const fresh = await getOrder(orderId);
  if (fresh && fresh.payment_status === 'pending' && fresh.total_paise > 0) {
    throw new Error('Collect the payment first, then close the bill.');
  }
  const closed = await closeOrder(orderId, actor);
  await logAudit({
    businessId: order.business_id,
    actor,
    action: 'order.bill',
    entityType: 'order',
    entityId: orderId,
    details: { token: order.token_no, total: order.total_paise },
  });
  return closed;
}
