import { all, first, nowIso, run, transaction } from '@/db/client';
import { uuid } from '@/lib/ids';
import { logAudit } from './audit';
import type { AuthUser } from './auth';
import { closeOrder, getOrder, recordPayment, type Order } from './orders';
import { requireBusiness } from './settings';

/**
 * The live order flow between the waiter phone and the kitchen phone.
 *
 * 1. The waiter makes an order. It is open.
 * 2. The kitchen marks each item done. The order becomes preparing, then ready.
 * 3. The waiter serves the ready token and takes payment. The order completes.
 *
 * One small table, kitchen_item_status, holds the per-item state. It has
 * updated_at, so the sync keeps the newest kitchen tap on every phone.
 */

export type BoardItem = {
  id: string;
  name: string;
  qty: number;
  notes: string | null;
  variant: string | null;
  done: boolean;
  doneAt: string | null;
};

export type LiveToken = {
  id: string;
  tokenNo: number;
  status: string;
  paymentStatus: string;
  totalPaise: number;
  paidPaise: number;
  createdAt: string;
  notes: string | null;
  items: BoardItem[];
  doneCount: number;
  itemCount: number;
};

export type ItemDemand = {
  name: string;
  qty: number;
  rows: { orderId: string; itemId: string; tokenNo: number; qty: number; done: boolean; notes: string | null }[];
};

type LiveOrderRow = {
  id: string;
  token_no: number;
  status: string;
  payment_status: string;
  total_paise: number;
  paid_paise: number;
  notes: string | null;
  created_at: string;
};

async function itemsFor(orders: LiveOrderRow[]): Promise<LiveToken[]> {
  if (!orders.length) return [];
  const ids = orders.map((order) => order.id);
  const items = await all<{
    id: string;
    order_id: string;
    name: string;
    qty: number;
    notes: string | null;
    variant_name: string | null;
    status: string | null;
    done_at: string | null;
  }>(
    `SELECT oi.id, oi.order_id, oi.name, oi.qty, oi.notes, oi.variant_name,
            s.status, s.updated_at AS done_at
     FROM order_items oi
     LEFT JOIN kitchen_item_status s ON s.order_item_id = oi.id
     WHERE oi.order_id IN (${ids.map(() => '?').join(',')}) AND oi.removed_at IS NULL
     ORDER BY oi.created_at`,
    ids,
  );
  return orders.map((order) => {
    const rows = items
      .filter((item) => item.order_id === order.id)
      .map((item) => ({
        id: item.id,
        name: item.name,
        qty: item.qty,
        notes: item.notes,
        variant: item.variant_name,
        done: item.status === 'done',
        doneAt: item.done_at,
      }));
    return {
      id: order.id,
      tokenNo: order.token_no,
      status: order.status,
      paymentStatus: order.payment_status,
      totalPaise: order.total_paise,
      paidPaise: order.paid_paise,
      createdAt: order.created_at,
      notes: order.notes,
      items: rows,
      doneCount: rows.filter((row) => row.done).length,
      itemCount: rows.length,
    };
  });
}

const LIVE_ORDER_COLUMNS = `id, token_no, status, payment_status, total_paise, paid_paise, notes, created_at`;

/** Open, preparing and ready tokens, oldest first. Used by the waiter phone. */
export async function liveTokens(): Promise<LiveToken[]> {
  const orders = await all<LiveOrderRow>(
    `SELECT ${LIVE_ORDER_COLUMNS} FROM orders
     WHERE status IN ('open','preparing','ready')
     ORDER BY token_no ASC LIMIT 200`,
  );
  return itemsFor(orders);
}

/** Only the tokens that the kitchen finished. The waiter serves these. */
export async function readyTokens(): Promise<LiveToken[]> {
  const orders = await all<LiveOrderRow>(
    `SELECT ${LIVE_ORDER_COLUMNS} FROM orders WHERE status = 'ready' ORDER BY token_no ASC LIMIT 100`,
  );
  return itemsFor(orders);
}

/** Orders the kitchen still has to make. A ready order leaves this board. */
export async function kitchenOrderBoard(): Promise<LiveToken[]> {
  const orders = await all<LiveOrderRow>(
    `SELECT ${LIVE_ORDER_COLUMNS} FROM orders
     WHERE status IN ('open','preparing')
     ORDER BY token_no ASC LIMIT 100`,
  );
  return itemsFor(orders);
}

/** The same open work, grouped by item name: Fries 10, Burger 4, and so on. */
export async function kitchenItemDemand(): Promise<ItemDemand[]> {
  const tokens = await kitchenOrderBoard();
  const map = new Map<string, ItemDemand>();
  for (const token of tokens) {
    for (const item of token.items) {
      if (item.done) continue;
      const entry = map.get(item.name) ?? { name: item.name, qty: 0, rows: [] };
      entry.qty += item.qty;
      entry.rows.push({
        orderId: token.id,
        itemId: item.id,
        tokenNo: token.tokenNo,
        qty: item.qty,
        done: item.done,
        notes: item.notes,
      });
      map.set(item.name, entry);
    }
  }
  return Array.from(map.values()).sort((a, b) => b.qty - a.qty);
}

async function orderStatusFromItems(orderId: string): Promise<'open' | 'preparing' | 'ready'> {
  const counts = await first<{ total: number; done: number }>(
    `SELECT COUNT(*) AS total,
            COALESCE(SUM(CASE WHEN s.status = 'done' THEN 1 ELSE 0 END), 0) AS done
     FROM order_items oi
     LEFT JOIN kitchen_item_status s ON s.order_item_id = oi.id
     WHERE oi.order_id = ? AND oi.removed_at IS NULL`,
    [orderId],
  );
  const total = counts?.total ?? 0;
  const done = counts?.done ?? 0;
  if (total > 0 && done >= total) return 'ready';
  if (done > 0) return 'preparing';
  return 'open';
}

/** The kitchen taps Done on one item. This also moves the token status. */
export async function setItemDone(itemId: string, done: boolean, actor: AuthUser): Promise<string> {
  const item = await first<{ id: string; order_id: string; name: string; qty: number }>(
    'SELECT id, order_id, name, qty FROM order_items WHERE id = ? AND removed_at IS NULL',
    [itemId],
  );
  if (!item) throw new Error('This item is not on the token.');
  const order = await first<{ id: string; status: string }>('SELECT id, status FROM orders WHERE id = ?', [item.order_id]);
  if (!order) throw new Error('Order not found.');
  if (!['open', 'preparing', 'ready'].includes(order.status)) {
    throw new Error('This token is already finished.');
  }

  let nextStatus = order.status;
  await transaction(async () => {
    const business = await requireBusiness();
    const now = nowIso();
    await run(
      `INSERT INTO kitchen_item_status (id, business_id, order_id, order_item_id, status, updated_by, updated_at, sync_status)
       VALUES (?,?,?,?,?,?,?,'pending')
       ON CONFLICT(id) DO UPDATE SET status = excluded.status, updated_by = excluded.updated_by, updated_at = excluded.updated_at, sync_status = 'pending'`,
      [item.id, business.id, item.order_id, item.id, done ? 'done' : 'pending', actor.id, now],
    );
    nextStatus = await orderStatusFromItems(item.order_id);
    // Touching updated_at makes this newer order row win on the other phones.
    await run('UPDATE orders SET status = ?, updated_at = ?, version = version + 1 WHERE id = ?', [
      nextStatus,
      now,
      item.order_id,
    ]);
    await run('INSERT INTO order_events (id, order_id, type, data_json, actor_id, actor_name, created_at) VALUES (?,?,?,?,?,?,?)', [
      uuid(),
      item.order_id,
      done ? 'kitchen:item_done' : 'kitchen:item_undo',
      JSON.stringify({ name: item.name, qty: item.qty }),
      actor.id,
      actor.name,
      now,
    ]);
  });
  return nextStatus;
}

/** Marks every item of one token done in one tap. */
export async function setOrderDone(orderId: string, actor: AuthUser): Promise<string> {
  const items = await all<{ id: string }>(
    `SELECT oi.id FROM order_items oi
     LEFT JOIN kitchen_item_status s ON s.order_item_id = oi.id
     WHERE oi.order_id = ? AND oi.removed_at IS NULL AND COALESCE(s.status, 'pending') <> 'done'`,
    [orderId],
  );
  let status = 'open';
  for (const item of items) {
    status = await setItemDone(item.id, true, actor);
  }
  return status;
}

/** The waiter serves a ready token. Takes the payment first when it is due. */
export async function serveToken(
  orderId: string,
  payment: { method: 'cash' | 'upi' | 'card'; amountPaise: number } | null,
  actor: AuthUser,
): Promise<Order> {
  const order = await getOrder(orderId);
  if (!order) throw new Error('Order not found.');
  if (order.status === 'completed') throw new Error('This token is already served.');
  if (order.status === 'cancelled') throw new Error('This order is cancelled.');
  if (payment && payment.amountPaise > 0) {
    await recordPayment(orderId, { method: payment.method, amountPaise: payment.amountPaise }, actor);
  }
  const fresh = await getOrder(orderId);
  if (fresh && fresh.payment_status === 'pending' && fresh.total_paise > 0) {
    throw new Error('Collect the payment first, then serve.');
  }
  const closed = await closeOrder(orderId, actor);
  await run('UPDATE orders SET served_at = ? WHERE id = ?', [nowIso(), orderId]);
  await logAudit({
    businessId: order.business_id,
    actor,
    action: 'order.serve',
    entityType: 'order',
    entityId: orderId,
    details: { token: order.token_no },
  });
  return closed;
}
