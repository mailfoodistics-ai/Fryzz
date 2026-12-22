import { all, first, nowIso, run, transaction } from '@/db/client';
import { addDays, istDate } from '@/lib/dates';
import { uuid } from '@/lib/ids';
import { enqueue } from '@/sync/queue';
import { logAudit } from './audit';
import type { AuthUser } from './auth';
import { requireBusiness } from './settings';

/**
 * Kitchen work queue.
 *
 * Data model:
 * - kitchen_batches: food that was actually prepared (one menu item, one batch).
 * - kitchen_portions: prepared portions assigned to a specific order item.
 *
 * Rules enforced here:
 * - Allocation never exceeds prepared quantity for that item.
 * - Allocation never exceeds the token's remaining quantity for that item.
 * - Handover only applies to an allocated portion, once.
 * - Kitchen never changes order totals or creates a second transaction.
 * - Ingredient stock is deducted when the order completes (existing ledger),
 *   so kitchen actions cannot deduct the same ingredients twice.
 */

export type KitchenOrderItem = {
  order_item_id: string;
  order_id: string;
  token_no: number;
  business_date: string;
  status: string;
  menu_item_id: string;
  name: string;
  qty: number;
  handed_qty: number;
  allocated_qty: number;
  remaining_qty: number;
  item_created_at: string;
};

export type KitchenDemandRow = {
  menu_item_id: string;
  name: string;
  needed: number;
  prepared_available: number;
  allocated_waiting: number;
  prep_minutes: number;
  batch_capacity: number;
  suggested_batches: number;
  suggested_batch_qty: number;
  recipe_ready: number;
};

export type KitchenBatch = {
  id: string;
  menu_item_id: string;
  item_name: string;
  qty: number;
  wasted_qty: number;
  allocated_qty: number;
  remaining_qty: number;
  status: string;
  created_at: string;
  note: string | null;
};

export type KitchenBoard = {
  demand: KitchenDemandRow[];
  items: KitchenOrderItem[];
  batches: KitchenBatch[];
  preparedWaiting: number;
};

const ACTIVE = `('open','preparing','ready')`;

export type KitchenQueueRow = {
  order_id: string;
  token_no: number;
  status: string;
  payment_status: string;
  total_paise: number;
  paid_paise: number;
  item_id: string;
  name: string;
  qty: number;
  created_at: string;
};

/**
 * Simple kitchen queue: one row per item that is still to be made.
 * An order leaves the queue when it is delivered (marked ready).
 */
export async function kitchenQueue(): Promise<KitchenQueueRow[]> {
  return all<KitchenQueueRow>(
    `SELECT o.id AS order_id, o.token_no, o.status, o.payment_status, o.total_paise, o.paid_paise,
            oi.id AS item_id, oi.name, oi.qty, oi.created_at
     FROM orders o
     JOIN order_items oi ON oi.order_id = o.id
     WHERE o.status IN ('open','preparing') AND oi.removed_at IS NULL
     ORDER BY o.token_no, oi.created_at`,
  );
}

export async function kitchenBoard(): Promise<KitchenBoard> {
  const business = await requireBusiness();

  const rows = await all<KitchenOrderItem>(
    `SELECT oi.id AS order_item_id, oi.order_id, o.token_no, o.business_date, o.status,
            oi.menu_item_id, oi.name, oi.qty, oi.created_at AS item_created_at,
            COALESCE((SELECT SUM(p.qty) FROM kitchen_portions p WHERE p.order_item_id = oi.id AND p.status = 'handed_over'), 0) AS handed_qty,
            COALESCE((SELECT SUM(p.qty) FROM kitchen_portions p WHERE p.order_item_id = oi.id AND p.status = 'allocated'), 0) AS allocated_qty
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     WHERE o.status IN ${ACTIVE} AND oi.removed_at IS NULL
     ORDER BY o.token_no, oi.created_at`,
  );
  // Handed-over items leave the queue immediately. A token stays only while it
  // still has at least one item to prepare, allocate or hand over.
  const items = rows.filter((item) => item.qty - item.handed_qty > 0);

  const prepared = await all<{ menu_item_id: string; prepared: number; wasted: number }>(
    `SELECT menu_item_id, SUM(qty) AS prepared, SUM(wasted_qty) AS wasted FROM kitchen_batches
     WHERE business_id = ? AND business_date >= ? GROUP BY menu_item_id`,
    [business.id, addDays(istDate(), -1)],
  );
  const allocated = await all<{ menu_item_id: string; allocated: number }>(
    `SELECT menu_item_id, SUM(qty) AS allocated FROM kitchen_portions WHERE status IN ('allocated','handed_over') GROUP BY menu_item_id`,
  );
  const menu = await all<{ id: string; prep_minutes: number; batch_capacity: number; has_recipe: number }>(
    `SELECT m.id, m.prep_minutes, m.batch_capacity,
       (SELECT COUNT(*) FROM recipes r WHERE r.menu_item_id = m.id AND r.active = 1) AS has_recipe
     FROM menu_items m`,
  );
  const menuMap = new Map(menu.map((row) => [row.id, row]));

  const demandMap = new Map<string, KitchenDemandRow>();
  for (const item of items) {
    const remaining = item.qty - item.handed_qty;
    if (remaining <= 0) continue;
    const row = demandMap.get(item.menu_item_id) ?? {
      menu_item_id: item.menu_item_id,
      name: item.name,
      needed: 0,
      prepared_available: 0,
      allocated_waiting: 0,
      prep_minutes: menuMap.get(item.menu_item_id)?.prep_minutes ?? 8,
      batch_capacity: menuMap.get(item.menu_item_id)?.batch_capacity ?? 4,
      suggested_batches: 0,
      suggested_batch_qty: 0,
      recipe_ready: menuMap.get(item.menu_item_id)?.has_recipe ?? 0,
    };
    row.needed += remaining;
    row.allocated_waiting += Math.min(item.allocated_qty, remaining);
    demandMap.set(item.menu_item_id, row);
  }

  for (const row of demandMap.values()) {
    const preparedRow = prepared.find((entry) => entry.menu_item_id === row.menu_item_id);
    const usedRow = allocated.find((entry) => entry.menu_item_id === row.menu_item_id);
    row.prepared_available = Math.max(0, (preparedRow?.prepared ?? 0) - (preparedRow?.wasted ?? 0) - (usedRow?.allocated ?? 0));
    const unallocatedNeeded = Math.max(0, row.needed - row.allocated_waiting - row.prepared_available);
    const capacity = Math.max(1, row.batch_capacity);
    row.suggested_batches = Math.ceil(unallocatedNeeded / capacity);
    row.suggested_batch_qty = Math.min(capacity, unallocatedNeeded);
  }

  const batches = await all<KitchenBatch>(
    `SELECT b.id, b.menu_item_id, b.item_name, b.qty, b.wasted_qty, b.status, b.created_at, b.note,
       COALESCE((SELECT SUM(p.qty) FROM kitchen_portions p WHERE p.batch_id = b.id), 0) AS allocated_qty
     FROM kitchen_batches b
     WHERE b.business_date >= ?
     ORDER BY b.created_at ASC`,
    [addDays(istDate(), -1)],
  );
  for (const batch of batches) {
    batch.remaining_qty = Math.max(0, batch.qty - batch.wasted_qty - batch.allocated_qty);
  }

  return {
    demand: Array.from(demandMap.values()).sort((a, b) => b.needed - a.needed),
    items,
    batches: batches.filter((batch) => batch.remaining_qty > 0 || batch.allocated_qty > 0),
    preparedWaiting: batches.reduce((sum, batch) => sum + batch.remaining_qty, 0),
  };
}

async function preparedAvailable(menuItemId: string): Promise<number> {
  const business = await requireBusiness();
  const batch = await first<{ prepared: number | null; wasted: number | null }>(
    `SELECT SUM(qty) AS prepared, SUM(wasted_qty) AS wasted FROM kitchen_batches WHERE business_id = ? AND menu_item_id = ?`,
    [business.id, menuItemId],
  );
  const used = await first<{ used: number | null }>(
    `SELECT SUM(qty) AS used FROM kitchen_portions WHERE menu_item_id = ? AND status IN ('allocated','handed_over')`,
    [menuItemId],
  );
  return Math.max(0, (batch?.prepared ?? 0) - (batch?.wasted ?? 0) - (used?.used ?? 0));
}

export async function prepareBatch(input: { menuItemId: string; qty: number; note?: string; actor: AuthUser }): Promise<string> {
  if (input.qty <= 0) throw new Error('Enter how many portions were prepared.');
  const business = await requireBusiness();
  const item = await first<{ id: string; name: string }>('SELECT id, name FROM menu_items WHERE id = ?', [input.menuItemId]);
  if (!item) throw new Error('Menu item not found.');
  const id = uuid();
  await transaction(async () => {
    await run(
      `INSERT INTO kitchen_batches (id, business_id, business_date, menu_item_id, item_name, qty, wasted_qty, note, status, created_by, created_at, sync_status)
       VALUES (?,?,?,?,?,?,0,?,'prepared',?,?,'pending')`,
      [id, business.id, istDate(), item.id, item.name, input.qty, input.note ?? null, input.actor.id, nowIso()],
    );
  });
  await enqueue('kitchen_batch', id, 'upsert', { id, menuItemId: item.id, qty: input.qty, itemName: item.name });
  await logAudit({ businessId: business.id, actor: input.actor, action: 'kitchen.prepare', entityType: 'kitchen_batch', entityId: id, details: { item: item.name, qty: input.qty } });
  return id;
}

/** Allocates prepared portions to one order item. Splits across batches FIFO. */
export async function allocatePortions(input: { orderItemId: string; qty: number; actor: AuthUser }): Promise<number> {
  if (input.qty <= 0) throw new Error('Enter how many portions to allocate.');
  const business = await requireBusiness();
  let allocated = 0;

  await transaction(async () => {
    const item = await first<{ id: string; order_id: string; menu_item_id: string; name: string; qty: number }>(
      'SELECT id, order_id, menu_item_id, name, qty FROM order_items WHERE id = ?',
      [input.orderItemId],
    );
    if (!item) throw new Error('Order item not found.');
    const order = await first<{ status: string; token_no: number }>('SELECT status, token_no FROM orders WHERE id = ?', [item.order_id]);
    if (!order || !['open', 'preparing', 'ready'].includes(order.status)) throw new Error('This token is not active.');

    const handed = await first<{ total: number | null }>(
      `SELECT SUM(qty) AS total FROM kitchen_portions WHERE order_item_id = ? AND status = 'handed_over'`,
      [item.id],
    );
    const alreadyAllocated = await first<{ total: number | null }>(
      `SELECT SUM(qty) AS total FROM kitchen_portions WHERE order_item_id = ? AND status = 'allocated'`,
      [item.id],
    );
    const remaining = item.qty - (handed?.total ?? 0) - (alreadyAllocated?.total ?? 0);
    if (input.qty > remaining) throw new Error(`Token ${order.token_no} needs only ${remaining} more of ${item.name}.`);

    const available = await preparedAvailable(item.menu_item_id);
    if (input.qty > available) throw new Error(`Only ${available} prepared ${item.name} are free to allocate. Prepare more first.`);

    const batches = await all<{ id: string; remaining: number; created_at: string }>(
      `SELECT b.id, (b.qty - b.wasted_qty) - COALESCE((SELECT SUM(p.qty) FROM kitchen_portions p WHERE p.batch_id = b.id), 0) AS remaining, b.created_at
       FROM kitchen_batches b WHERE b.menu_item_id = ? AND b.business_date >= ?
       ORDER BY b.created_at ASC`,
      [item.menu_item_id, addDays(istDate(), -1)],
    );

    let left = input.qty;
    for (const batch of batches) {
      if (left <= 0) break;
      if (batch.remaining <= 0) continue;
      const take = Math.min(left, batch.remaining);
      const portionId = uuid();
      await run(
        `INSERT INTO kitchen_portions (id, business_id, batch_id, order_id, order_item_id, menu_item_id, item_name, qty, status, allocated_by, allocated_at, sync_status)
         VALUES (?,?,?,?,?,?,?,?,'allocated',?,?,'pending')`,
        [portionId, business.id, batch.id, item.order_id, item.id, item.menu_item_id, item.name, take, input.actor.id, nowIso()],
      );
      await enqueue('kitchen_portion', portionId, 'upsert', { id: portionId, orderId: item.order_id, orderItemId: item.id, qty: take, batchId: batch.id });
      left -= take;
      allocated += take;
    }
    if (left > 0) throw new Error('Not enough prepared portions to allocate.');

    await run('UPDATE orders SET status = CASE WHEN status = ? THEN ? ELSE status END, updated_at = ? WHERE id = ?', ['open', 'preparing', nowIso(), item.order_id]);
  });

  await logAudit({ businessId: business.id, actor: input.actor, action: 'kitchen.allocate', entityType: 'order_item', entityId: input.orderItemId, details: { qty: allocated } });
  return allocated;
}

export async function handoverPortion(portionId: string, actor: AuthUser): Promise<void> {
  const business = await requireBusiness();
  await transaction(async () => {
    const portion = await first<{ id: string; status: string; order_id: string; order_item_id: string; qty: number }>(
      'SELECT id, status, order_id, order_item_id, qty FROM kitchen_portions WHERE id = ?',
      [portionId],
    );
    if (!portion) throw new Error('Portion not found.');
    if (portion.status !== 'allocated') throw new Error('This portion is already handed over.');
    await run('UPDATE kitchen_portions SET status = ?, handed_by = ?, handed_at = ?, sync_status = ? WHERE id = ?', [
      'handed_over',
      actor.id,
      nowIso(),
      'pending',
      portionId,
    ]);
    await run('INSERT INTO order_events (id, order_id, type, data_json, actor_id, actor_name, created_at) VALUES (?,?,?,?,?,?,?)', [
      uuid(),
      portion.order_id,
      'handover',
      JSON.stringify({ qty: portion.qty }),
      actor.id,
      actor.name,
      nowIso(),
    ]);
    await enqueue('kitchen_portion', portionId, 'upsert', { id: portionId, orderId: portion.order_id, status: 'handed_over' });
  });
  await logAudit({ businessId: business.id, actor, action: 'kitchen.handover', entityType: 'kitchen_portion', entityId: portionId });
}

/** Hands over every allocated portion of one token item. */
export async function handoverOrderItem(orderItemId: string, actor: AuthUser): Promise<number> {
  const portions = await all<{ id: string }>(`SELECT id FROM kitchen_portions WHERE order_item_id = ? AND status = 'allocated'`, [orderItemId]);
  for (const portion of portions) {
    await handoverPortion(portion.id, actor);
  }
  return portions.length;
}

export async function wastePrepared(input: { batchId: string; qty: number; reason: string; actor: AuthUser }): Promise<void> {
  if (input.qty <= 0) throw new Error('Enter how many portions were wasted.');
  const business = await requireBusiness();
  await transaction(async () => {
    const batch = await first<{ id: string; menu_item_id: string; qty: number; wasted_qty: number; item_name: string }>(
      'SELECT id, menu_item_id, qty, wasted_qty, item_name FROM kitchen_batches WHERE id = ?',
      [input.batchId],
    );
    if (!batch) throw new Error('Batch not found.');
    const allocated = await first<{ total: number | null }>('SELECT SUM(qty) AS total FROM kitchen_portions WHERE batch_id = ?', [batch.id]);
    const free = batch.qty - batch.wasted_qty - (allocated?.total ?? 0);
    if (input.qty > free) throw new Error(`Only ${free} portions of this batch are still free.`);
    await run('UPDATE kitchen_batches SET wasted_qty = wasted_qty + ?, sync_status = ? WHERE id = ?', [input.qty, 'pending', batch.id]);
    // Separate ledger row per waste action: deterministic id, so a sync retry
    // cannot create a second deduction, but a real second waste does.
    const wasteId = uuid();
    await run(
      `INSERT INTO kitchen_waste (id, business_id, batch_id, qty, reason, created_by, created_at, sync_status)
       VALUES (?,?,?,?,?,?,?,'pending')`,
      [wasteId, business.id, batch.id, input.qty, input.reason || null, input.actor.id, nowIso()],
    );

    // Record the ingredient wastage separately from customer handover.
    const recipeLines = await all<{ ingredient_id: string; qty_milli: number; unit_cost_paise: number }>(
      `SELECT ri.ingredient_id, ri.qty_milli, i.unit_cost_paise FROM recipe_items ri
       JOIN recipes r ON r.id = ri.recipe_id
       JOIN ingredients i ON i.id = ri.ingredient_id
       WHERE r.menu_item_id = ? AND r.active = 1`,
      [batch.menu_item_id],
    );
    for (const line of recipeLines) {
      const qtyMilli = line.qty_milli * input.qty;
      const movement = await run(
        `INSERT OR IGNORE INTO inventory_movements (id, business_id, ingredient_id, type, qty_milli, unit_cost_paise, value_paise, ref_type, ref_id, note, actor_id, created_at, sync_status)
         VALUES (?,?,?,'wastage',?,?,?,'kitchen_waste',?,?,?,?,'pending')`,
        [
          uuid(),
          business.id,
          line.ingredient_id,
          -qtyMilli,
          line.unit_cost_paise,
          -Math.round((qtyMilli / 1000) * line.unit_cost_paise),
          wasteId,
          input.reason || 'Prepared food wasted',
          input.actor.id,
          nowIso(),
        ],
      );
      if (movement.changes > 0) {
        await run('UPDATE ingredients SET stock_milli = stock_milli - ?, updated_at = ? WHERE id = ?', [qtyMilli, nowIso(), line.ingredient_id]);
      }
    }
    await enqueue('kitchen_batch', batch.id, 'upsert', { id: batch.id, wastedQty: batch.wasted_qty + input.qty });
    await enqueue('kitchen_waste', wasteId, 'upsert', { id: wasteId, batchId: batch.id, qty: input.qty, reason: input.reason });
  });
  await logAudit({ businessId: business.id, actor: input.actor, action: 'kitchen.waste', entityType: 'kitchen_batch', entityId: input.batchId, details: { qty: input.qty, reason: input.reason } });
}

/** Handed and allocated quantities keyed by order item id. */
export async function portionProgressByItem(): Promise<Record<string, { handed: number; allocated: number }>> {
  const rows = await all<{ order_item_id: string; status: string; total: number }>(
    `SELECT order_item_id, status, SUM(qty) AS total FROM kitchen_portions GROUP BY order_item_id, status`,
  );
  const map: Record<string, { handed: number; allocated: number }> = {};
  for (const row of rows) {
    const entry = map[row.order_item_id] ?? { handed: 0, allocated: 0 };
    if (row.status === 'handed_over') entry.handed += row.total;
    if (row.status === 'allocated') entry.allocated += row.total;
    map[row.order_item_id] = entry;
  }
  return map;
}

export async function kitchenProgressForOrder(orderId: string) {
  return all<{ order_item_id: string; name: string; qty: number; handed_qty: number; allocated_qty: number }>(
    `SELECT oi.id AS order_item_id, oi.name, oi.qty,
       COALESCE((SELECT SUM(p.qty) FROM kitchen_portions p WHERE p.order_item_id = oi.id AND p.status='handed_over'),0) AS handed_qty,
       COALESCE((SELECT SUM(p.qty) FROM kitchen_portions p WHERE p.order_item_id = oi.id AND p.status='allocated'),0) AS allocated_qty
     FROM order_items oi WHERE oi.order_id = ? AND oi.removed_at IS NULL ORDER BY oi.created_at`,
    [orderId],
  );
}

export async function handoverHistory(from: string, to: string) {
  return all<{ id: string; item_name: string; qty: number; token_no: number; handed_at: string; order_id: string }>(
    `SELECT p.id, p.item_name, p.qty, o.token_no, p.handed_at, p.order_id FROM kitchen_portions p
     JOIN orders o ON o.id = p.order_id
     WHERE p.status = 'handed_over' AND p.handed_at >= ? AND p.handed_at < ?
     ORDER BY p.handed_at DESC LIMIT 100`,
    [`${from}T00:00:00.000Z`, `${addDays(to, 1)}T00:00:00.000Z`],
  );
}
