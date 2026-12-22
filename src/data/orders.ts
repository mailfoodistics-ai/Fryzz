import { all, first, nowIso, run, transaction } from '@/db/client';
import { istDate } from '@/lib/dates';
import { computeTotals, type CalcInputLine, type Totals } from '@/lib/gst';
import { secureToken, uuid } from '@/lib/ids';
import { enqueue } from '@/sync/queue';
import { logAudit } from './audit';
import type { AuthUser } from './auth';
import { getDeviceId } from './auth';
import { getGstSettings, requireBusiness, getWorkflow } from './settings';
import { allocateToken } from './tokens';

export type OrderStatus = 'open' | 'preparing' | 'ready' | 'completed' | 'cancelled';
export type PaymentStatus = 'pending' | 'partially_paid' | 'paid' | 'refunded' | 'partially_refunded';

export type Order = {
  id: string;
  business_id: string;
  device_id: string;
  token_no: number;
  business_date: string;
  status: OrderStatus;
  payment_status: PaymentStatus;
  workflow: 'immediate' | 'postpaid';
  subtotal_paise: number;
  discount_paise: number;
  tax_paise: number;
  total_paise: number;
  paid_paise: number;
  refunded_paise: number;
  customer_id: string | null;
  customer_name: string | null;
  notes: string | null;
  invoice_no: string | null;
  qr_token: string;
  created_by: string;
  created_by_name: string | null;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  sync_status: string;
  idempotency_key: string;
  version: number;
  printed_at: string | null;
};

export type OrderItem = {
  id: string;
  order_id: string;
  menu_item_id: string;
  name: string;
  qty: number;
  unit_price_paise: number;
  discount_paise: number;
  gst_rate: number;
  line_total_paise: number;
  tax_paise: number;
  variant_name: string | null;
  addons_json: string | null;
  notes: string | null;
  created_at: string;
  removed_at: string | null;
};

export type Payment = {
  id: string;
  order_id: string;
  business_id: string;
  amount_paise: number;
  method: string;
  reference: string | null;
  status: string;
  created_by: string;
  created_at: string;
  sync_status: string;
  idempotency_key: string;
  note: string | null;
};

export type NewLineInput = {
  menuItemId: string;
  name: string;
  qty: number;
  unitPricePaise: number;
  gstRate: number;
  variantName?: string | null;
  addons?: { name: string; pricePaise: number }[] | null;
  notes?: string | null;
};

async function calcContext() {
  const gst = await getGstSettings();
  return {
    gstEnabled: !!gst?.enabled,
    inclusive: !!gst?.inclusive,
  };
}

function lineFromRow(item: OrderItem): CalcInputLine {
  let addons: { name: string; pricePaise: number }[] | null = null;
  if (item.addons_json) {
    try {
      addons = JSON.parse(item.addons_json);
    } catch {
      addons = null;
    }
  }
  return {
    menuItemId: item.menu_item_id,
    name: item.name,
    qty: item.qty,
    unitPricePaise: item.unit_price_paise,
    gstRate: item.gst_rate,
    variantName: item.variant_name,
    addons,
    notes: item.notes,
  };
}

function paymentStatusFor(total: number, paid: number, refunded: number): PaymentStatus {
  if (refunded > 0) {
    if (refunded >= paid && paid >= total && total > 0) return 'refunded';
    return 'partially_refunded';
  }
  if (total <= 0) return paid > 0 ? 'paid' : 'pending';
  if (paid >= total) return 'paid';
  if (paid > 0) return 'partially_paid';
  return 'pending';
}

async function insertItems(orderId: string, lines: NewLineInput[], totals: Totals): Promise<void> {
  const now = nowIso();
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const calc = totals.lines[i];
    if (!calc) continue;
    await run(
      `INSERT INTO order_items (id, order_id, menu_item_id, name, qty, unit_price_paise, discount_paise, gst_rate, line_total_paise, tax_paise, variant_name, addons_json, notes, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        uuid(),
        orderId,
        line.menuItemId,
        line.name,
        line.qty,
        line.unitPricePaise,
        calc.discountPaise,
        line.gstRate,
        calc.totalPaise,
        calc.taxPaise,
        line.variantName ?? null,
        line.addons ? JSON.stringify(line.addons) : null,
        line.notes ?? null,
        now,
      ],
    );
  }
}

async function addEvent(orderId: string, type: string, actor: AuthUser, data?: unknown): Promise<void> {
  await run('INSERT INTO order_events (id, order_id, type, data_json, actor_id, actor_name, created_at) VALUES (?,?,?,?,?,?,?)', [
    uuid(),
    orderId,
    type,
    data ? JSON.stringify(data) : null,
    actor.id,
    actor.name,
    nowIso(),
  ]);
}

/** Creates an idempotent sync payload for the order and its children. */
async function enqueueOrder(orderId: string): Promise<void> {
  const order = await first<Order>('SELECT * FROM orders WHERE id = ?', [orderId]);
  if (!order) return;
  const items = await all<OrderItem>('SELECT * FROM order_items WHERE order_id = ?', [orderId]);
  const payments = await all<Payment>('SELECT * FROM payments WHERE order_id = ?', [orderId]);
  await enqueue('order', order.id, 'upsert', { order, items, payments });
}

export async function deductInventory(orderId: string, actor: Pick<AuthUser, 'id'> | null): Promise<void> {
  const business = await requireBusiness();
  const items = await all<OrderItem>('SELECT * FROM order_items WHERE order_id = ? AND removed_at IS NULL', [orderId]);
  const used = new Map<string, number>();
  for (const item of items) {
    const recipeLines = await all<{ ingredient_id: string; qty_milli: number }>(
      `SELECT ri.ingredient_id, ri.qty_milli FROM recipe_items ri
       JOIN recipes r ON r.id = ri.recipe_id
       WHERE r.menu_item_id = ? AND r.active = 1`,
      [item.menu_item_id],
    );
    for (const line of recipeLines) {
      used.set(line.ingredient_id, (used.get(line.ingredient_id) ?? 0) + line.qty_milli * item.qty);
    }
  }
  const now = nowIso();
  for (const [ingredientId, qtyMilli] of used) {
    const ingredient = await first<{ id: string; unit_cost_paise: number }>('SELECT id, unit_cost_paise FROM ingredients WHERE id = ?', [ingredientId]);
    if (!ingredient) continue;
    const result = await run(
      `INSERT OR IGNORE INTO inventory_movements (id, business_id, ingredient_id, type, qty_milli, unit_cost_paise, value_paise, ref_type, ref_id, note, actor_id, created_at, sync_status)
       VALUES (?,?,?,'sale',?,?,?,'order',?,?,?,?,'pending')`,
      [
        uuid(),
        business.id,
        ingredientId,
        -qtyMilli,
        ingredient.unit_cost_paise,
        -Math.round((qtyMilli / 1000) * ingredient.unit_cost_paise),
        orderId,
        'Sold with order',
        actor?.id ?? null,
        now,
      ],
    );
    if (result.changes > 0) {
      await run('UPDATE ingredients SET stock_milli = stock_milli - ?, updated_at=? WHERE id = ?', [qtyMilli, now, ingredientId]);
    }
  }
}

export async function reverseInventory(orderId: string, actor: Pick<AuthUser, 'id'>, reason: string): Promise<void> {
  const business = await requireBusiness();
  const movements = await all<{ ingredient_id: string; qty_milli: number; unit_cost_paise: number }>(
    `SELECT ingredient_id, qty_milli, unit_cost_paise FROM inventory_movements WHERE ref_type='order' AND ref_id=? AND type='sale'`,
    [orderId],
  );
  const now = nowIso();
  for (const movement of movements) {
    const result = await run(
      `INSERT OR IGNORE INTO inventory_movements (id, business_id, ingredient_id, type, qty_milli, unit_cost_paise, value_paise, ref_type, ref_id, note, actor_id, created_at, sync_status)
       VALUES (?,?,?,'reversal',?,?,?,'order_reversal',?,?,?,?,'pending')`,
      [
        uuid(),
        business.id,
        movement.ingredient_id,
        -movement.qty_milli,
        movement.unit_cost_paise,
        Math.round((-movement.qty_milli / 1000) * movement.unit_cost_paise),
        orderId,
        reason,
        actor.id,
        now,
      ],
    );
    if (result.changes > 0) {
      await run('UPDATE ingredients SET stock_milli = stock_milli + ?, updated_at=? WHERE id = ?', [-movement.qty_milli, now, movement.ingredient_id]);
    }
  }
}

export async function issueInvoice(orderId: string): Promise<string> {
  const existing = await first<{ invoice_no: string }>('SELECT invoice_no FROM invoices WHERE order_id = ?', [orderId]);
  if (existing) return existing.invoice_no;
  const business = await requireBusiness();
  const order = await first<Order>('SELECT * FROM orders WHERE id = ?', [orderId]);
  if (!order) throw new Error('Order not found.');
  const gst = await getGstSettings();
  const gstEnabled = !!gst?.enabled;
  const taxable = gstEnabled ? order.total_paise - order.tax_paise : order.total_paise;

  const sequence = gst?.next_invoice_no ?? 1;
  const prefix = (gstEnabled ? gst?.invoice_prefix : 'FRZ') || 'FRZ';
  const datePart = order.business_date.replace(/-/g, '').slice(2);
  const invoiceNo = `${prefix}/${datePart}/${String(sequence).padStart(4, '0')}`;

  await run(
    `INSERT INTO invoices (id, business_id, order_id, invoice_no, token_no, total_paise, taxable_paise, tax_paise, issued_at, status, immutable)
     VALUES (?,?,?,?,?,?,?,?,?,'issued',1)`,
    [uuid(), business.id, order.id, invoiceNo, order.token_no, order.total_paise, taxable, order.tax_paise, nowIso()],
  );
  if (gst) {
    await run('UPDATE gst_settings SET next_invoice_no = next_invoice_no + 1 WHERE business_id = ?', [gst.business_id]);
  }
  await run('UPDATE orders SET invoice_no=?, updated_at=? WHERE id=?', [invoiceNo, nowIso(), order.id]);
  return invoiceNo;
}

export type CreateOrderInput = {
  lines: NewLineInput[];
  discountPaise?: number;
  workflow?: 'immediate' | 'postpaid';
  /** Paid orders normally close at once. Set this to send them to the kitchen first. */
  keepOpen?: boolean;
  payment?: { method: 'cash' | 'upi' | 'card'; amountPaise: number; reference?: string | null } | null;
  customerName?: string | null;
  customerId?: string | null;
  notes?: string | null;
  actor: AuthUser;
};

/**
 * Creates an order atomically: token, items, payments, invoice, stock movements and
 * the sync queue entry all commit together. Never performs network calls.
 */
export async function createOrder(input: CreateOrderInput): Promise<Order> {
  if (!input.lines.length) throw new Error('Cart is empty.');
  const business = await requireBusiness();
  const deviceId = await getDeviceId();
  const workflow = input.workflow ?? (await getWorkflow());
  const ctx = await calcContext();
  const totals = computeTotals(input.lines, { ...ctx, orderDiscountPaise: input.discountPaise ?? 0 });
  const businessDate = istDate();
  const orderId = uuid();
  const now = nowIso();

  await transaction(async () => {
    const tokenNo = await allocateToken(businessDate);
    const immediate = workflow === 'immediate';
    const stayOpen = immediate && input.keepOpen === true;
    const paid = input.payment ? Math.max(0, input.payment.amountPaise) : 0;
    const status: OrderStatus = immediate && !stayOpen ? 'completed' : 'open';
    const closedAt = status === 'completed' ? now : null;
    const paymentStatus = immediate ? paymentStatusFor(totals.totalPaise, paid, 0) : 'pending';

    await run(
      `INSERT INTO orders (id, business_id, device_id, token_no, business_date, status, payment_status, workflow, subtotal_paise, discount_paise, tax_paise, total_paise, paid_paise, refunded_paise, customer_id, customer_name, notes, qr_token, created_by, created_by_name, created_at, updated_at, closed_at, sync_status, idempotency_key, version)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?,?,?,?,?,?,?,?,'pending',?,1)`,
      [
        orderId,
        business.id,
        deviceId,
        tokenNo,
        businessDate,
        status,
        paymentStatus,
        workflow,
        totals.subtotalPaise,
        totals.discountPaise,
        totals.taxPaise,
        totals.totalPaise,
        paid,
        input.customerId ?? null,
        input.customerName ?? null,
        input.notes ?? null,
        secureToken(16),
        input.actor.id,
        input.actor.name,
        now,
        now,
        closedAt,
        `order:${orderId}`,
      ],
    );

    await insertItems(orderId, input.lines, totals);
    await addEvent(orderId, 'created', input.actor, { workflow, total: totals.totalPaise, token: tokenNo });
    await enqueueOrder(orderId);

    if (input.payment && paid > 0) {
      const paymentId = uuid();
      await run(
        `INSERT INTO payments (id, order_id, business_id, amount_paise, method, reference, status, created_by, created_at, sync_status, idempotency_key, note)
         VALUES (?,?,?,?,?,?,'captured',?,?,'pending',?,?)`,
        [paymentId, orderId, business.id, paid, input.payment.method, input.payment.reference ?? null, input.actor.id, now, `payment:${paymentId}`, null],
      );
    }

    if (status === 'completed') {
      await deductInventory(orderId, input.actor);
      await issueInvoice(orderId);
    }
  });

  await logAudit({
    businessId: business.id,
    actor: input.actor,
    action: 'order.create',
    entityType: 'order',
    entityId: orderId,
    details: { totalPaise: totals.totalPaise, workflow, mode: input.payment?.method ?? null },
  });

  return (await getOrder(orderId))!;
}

export async function getOrder(id: string): Promise<Order | null> {
  return first<Order>('SELECT * FROM orders WHERE id = ?', [id]);
}

export async function getOrderByQr(qrToken: string): Promise<Order | null> {
  return first<Order>('SELECT * FROM orders WHERE qr_token = ?', [qrToken]);
}

export async function findOrderByToken(token: number, businessDate?: string): Promise<Order | null> {
  return first<Order>('SELECT * FROM orders WHERE token_no = ? AND business_date = ? ORDER BY created_at DESC LIMIT 1', [
    token,
    businessDate ?? istDate(),
  ]);
}

export async function orderItems(orderId: string): Promise<OrderItem[]> {
  return all<OrderItem>('SELECT * FROM order_items WHERE order_id = ? AND removed_at IS NULL ORDER BY created_at', [orderId]);
}

export async function orderPayments(orderId: string): Promise<Payment[]> {
  return all<Payment>('SELECT * FROM payments WHERE order_id = ? ORDER BY created_at', [orderId]);
}

export async function orderEvents(orderId: string) {
  return all<{ id: string; type: string; data_json: string | null; actor_name: string | null; created_at: string }>(
    'SELECT * FROM order_events WHERE order_id = ? ORDER BY created_at DESC',
    [orderId],
  );
}

export async function listOrders(options: {
  statuses?: OrderStatus[];
  from?: string;
  to?: string;
  limit?: number;
  paymentStatus?: PaymentStatus;
  search?: string;
}): Promise<Order[]> {
  const clauses: string[] = [];
  const params: (string | number)[] = [];
  if (options.statuses?.length) {
    clauses.push(`status IN (${options.statuses.map(() => '?').join(',')})`);
    params.push(...options.statuses);
  }
  if (options.from) {
    clauses.push('business_date >= ?');
    params.push(options.from);
  }
  if (options.to) {
    clauses.push('business_date <= ?');
    params.push(options.to);
  }
  if (options.paymentStatus) {
    clauses.push('payment_status = ?');
    params.push(options.paymentStatus);
  }
  if (options.search) {
    const numeric = Number(options.search.replace(/\D/g, ''));
    if (Number.isFinite(numeric) && numeric > 0) {
      clauses.push('(token_no = ? OR customer_name LIKE ?)');
      params.push(numeric, `%${options.search}%`);
      params.push(...[]);
    } else {
      clauses.push('customer_name LIKE ?');
      params.push(`%${options.search}%`);
    }
  }
  params.push(options.limit ?? 200);
  return all<Order>(
    `SELECT * FROM orders ${clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT ?`,
    params,
  );
}

export async function activeOrders(): Promise<Order[]> {
  return all<Order>(
    `SELECT * FROM orders WHERE status IN ('open','preparing','ready') ORDER BY business_date DESC, token_no ASC LIMIT 200`,
  );
}

/** Items of every active token, used by Live Orders and Kitchen. */
export async function activeOrderItems(): Promise<OrderItem[]> {
  return all<OrderItem>(
    `SELECT oi.* FROM order_items oi JOIN orders o ON o.id = oi.order_id
     WHERE o.status IN ('open','preparing','ready') AND oi.removed_at IS NULL
     ORDER BY oi.created_at`,
  );
}

/** Finished orders for History. Search covers token number, customer and item names. */
export async function historyOrders(options: { from?: string; to?: string; search?: string; limit?: number }): Promise<Order[]> {
  const clauses = ["status IN ('completed','cancelled')"];
  const params: (string | number)[] = [];
  if (options.from) {
    clauses.push('business_date >= ?');
    params.push(options.from);
  }
  if (options.to) {
    clauses.push('business_date <= ?');
    params.push(options.to);
  }
  if (options.search) {
    const term = options.search.trim();
    const numeric = Number(term.replace(/\D/g, ''));
    const like = `%${term}%`;
    if (Number.isFinite(numeric) && numeric > 0) {
      clauses.push('(token_no = ? OR customer_name LIKE ? OR invoice_no LIKE ? OR EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = orders.id AND oi.name LIKE ?))');
      params.push(numeric, like, like, like);
    } else {
      clauses.push('(customer_name LIKE ? OR invoice_no LIKE ? OR EXISTS (SELECT 1 FROM order_items oi WHERE oi.order_id = orders.id AND oi.name LIKE ?))');
      params.push(like, like, like);
    }
  }
  params.push(options.limit ?? 100);
  return all<Order>(`SELECT * FROM orders WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT ?`, params);
}


/** Adds items to an existing token. Never creates a new token. */
export async function appendItems(orderId: string, lines: NewLineInput[], actor: AuthUser, note?: string): Promise<Order> {
  if (!lines.length) throw new Error('Add at least one item.');
  const order = await getOrder(orderId);
  if (!order) throw new Error('Order not found.');
  if (order.status === 'completed' || order.status === 'cancelled') {
    throw new Error('This order is closed. Create a new order instead.');
  }
  const existing = await orderItems(orderId);
  const ctx = await calcContext();

  // Same item, variant, add-ons and note merge into one line so the token and
  // kitchen queue stay easy to read. Quantity is added, never a new token.
  const merged = new Map<string, number>();
  const newLines: NewLineInput[] = [];
  const keyOf = (input: { menuItemId: string; variantName?: string | null; addons?: { name: string; pricePaise: number }[] | null; notes?: string | null; unitPricePaise: number }) => {
    const addons = (input.addons ?? []).map((addon) => `${addon.name}:${addon.pricePaise}`).sort().join('|');
    return [input.menuItemId, input.variantName ?? '', addons, input.notes ?? '', input.unitPricePaise].join('::');
  };
  const existingKey = (row: OrderItem) => {
    let addons: { name: string; pricePaise: number }[] | null = null;
    if (row.addons_json) {
      try {
        addons = JSON.parse(row.addons_json);
      } catch {
        addons = null;
      }
    }
    return keyOf({ menuItemId: row.menu_item_id, variantName: row.variant_name, addons, notes: row.notes, unitPricePaise: row.unit_price_paise });
  };
  for (const line of lines) {
    const key = keyOf(line);
    const match = existing.find((row) => !merged.has(row.id) && existingKey(row) === key);
    if (match) merged.set(match.id, (merged.get(match.id) ?? match.qty) + line.qty);
    else newLines.push(line);
  }

  const calcLines = existing
    .map((row) => ({ ...lineFromRow(row), qty: merged.get(row.id) ?? row.qty }))
    .concat(newLines);
  const totals = computeTotals(calcLines, { ...ctx, orderDiscountPaise: order.discount_paise });

  await transaction(async () => {
    const now = nowIso();
    const addedTotal = totals.totalPaise - order.total_paise;

    for (let index = 0; index < existing.length; index += 1) {
      const row = existing[index];
      const newQty = merged.get(row.id);
      if (!newQty) continue;
      const calc = totals.lines[index];
      await run('UPDATE order_items SET qty=?, line_total_paise=?, tax_paise=?, discount_paise=? WHERE id=?', [
        newQty,
        calc.totalPaise,
        calc.taxPaise,
        calc.discountPaise,
        row.id,
      ]);
    }
    if (newLines.length) {
      await insertItems(orderId, newLines, { ...totals, lines: totals.lines.slice(existing.length) });
    }

    await run(
      `UPDATE orders SET subtotal_paise=?, tax_paise=?, total_paise=?, payment_status=?, updated_at=?, version=version+1 WHERE id=?`,
      [
        totals.subtotalPaise,
        totals.taxPaise,
        totals.totalPaise,
        paymentStatusFor(totals.totalPaise, order.paid_paise, order.refunded_paise),
        now,
        orderId,
      ],
    );
    await run('INSERT INTO order_item_additions (id, order_id, added_total_paise, item_count, actor_id, note, created_at) VALUES (?,?,?,?,?,?,?)', [
      uuid(),
      orderId,
      Math.max(0, addedTotal),
      lines.reduce((sum, line) => sum + line.qty, 0),
      actor.id,
      note ?? null,
      now,
    ]);
    await addEvent(orderId, 'items_added', actor, { total: Math.max(0, addedTotal) });
    await enqueueOrder(orderId);
  });

  await logAudit({
    businessId: order.business_id,
    actor,
    action: 'order.items.add',
    entityType: 'order',
    entityId: orderId,
    details: { lines: lines.length },
  });
  return (await getOrder(orderId))!;
}

export async function recordPayment(
  orderId: string,
  input: { amountPaise: number; method: 'cash' | 'upi' | 'card'; reference?: string | null; note?: string | null },
  actor: AuthUser,
): Promise<Order> {
  if (input.amountPaise === 0) throw new Error('Payment amount must be greater than zero.');
  const order = await getOrder(orderId);
  if (!order) throw new Error('Order not found.');
  if (order.status === 'cancelled') throw new Error('Cannot take payment for a cancelled order.');

  const paid = Math.max(0, order.paid_paise) + input.amountPaise;
  await transaction(async () => {
    const paymentId = uuid();
    await run(
      `INSERT INTO payments (id, order_id, business_id, amount_paise, method, reference, status, created_by, created_at, sync_status, idempotency_key, note)
       VALUES (?,?,?,?,?,?,'captured',?,?,'pending',?,?)`,
      [paymentId, orderId, order.business_id, input.amountPaise, input.method, input.reference ?? null, actor.id, nowIso(), `payment:${paymentId}`, input.note ?? null],
    );
    await run('UPDATE orders SET paid_paise=?, payment_status=?, updated_at=?, version=version+1 WHERE id=?', [
      paid,
      paymentStatusFor(order.total_paise, paid, order.refunded_paise),
      nowIso(),
      orderId,
    ]);
    await addEvent(orderId, 'payment', actor, { amountPaise: input.amountPaise, method: input.method });
    await enqueueOrder(orderId);
  });
  await logAudit({
    businessId: order.business_id,
    actor,
    action: 'payment.record',
    entityType: 'order',
    entityId: orderId,
    details: { amountPaise: input.amountPaise, method: input.method },
  });
  return (await getOrder(orderId))!;
}

export async function updateOrderStatus(orderId: string, status: OrderStatus, actor: AuthUser): Promise<void> {
  const order = await getOrder(orderId);
  if (!order) throw new Error('Order not found.');
  if (order.status === 'cancelled') throw new Error('Cancelled orders cannot change status.');
  if (status === 'completed') {
    await closeOrder(orderId, actor);
    return;
  }
  await run('UPDATE orders SET status=?, updated_at=?, version=version+1 WHERE id=?', [status, nowIso(), orderId]);
  await addEvent(orderId, `status:${status}`, actor);
  await enqueueOrder(orderId);
}

/** Finalises an order: invoice, stock deduction (once) and closure. */
export async function closeOrder(orderId: string, actor: AuthUser): Promise<Order> {
  const order = await getOrder(orderId);
  if (!order) throw new Error('Order not found.');
  if (order.status === 'cancelled') throw new Error('Cancelled orders cannot be closed.');
  if (order.status === 'completed') return order;

  await transaction(async () => {
    const now = nowIso();
    await run('UPDATE orders SET status=?, closed_at=?, updated_at=?, version=version+1 WHERE id=?', ['completed', now, now, orderId]);
    await deductInventory(orderId, actor);
    await issueInvoice(orderId);
    await addEvent(orderId, 'closed', actor, { paid: order.paid_paise, total: order.total_paise });
    await enqueueOrder(orderId);
  });

  await logAudit({ businessId: order.business_id, actor, action: 'order.close', entityType: 'order', entityId: orderId });
  return (await getOrder(orderId))!;
}

/** Removes one line from an active token. Stock is untouched because nothing was sold yet. */
export async function cancelOrderItem(orderItemId: string, reason: string, actor: AuthUser): Promise<Order> {
  const item = await first<OrderItem>('SELECT * FROM order_items WHERE id = ?', [orderItemId]);
  if (!item) throw new Error('Order item not found.');
  const order = await getOrder(item.order_id);
  if (!order) throw new Error('Order not found.');
  if (!['open', 'preparing', 'ready'].includes(order.status)) throw new Error('Items on a closed bill cannot be removed. Use a refund instead.');
  const handed = await first<{ total: number | null }>(
    `SELECT SUM(qty) AS total FROM kitchen_portions WHERE order_item_id = ? AND status = 'handed_over'`,
    [orderItemId],
  );
  if ((handed?.total ?? 0) > 0) throw new Error('This item is partly handed over. Use a refund instead.');

  const remaining = (await orderItems(order.id)).filter((row) => row.id !== orderItemId);
  const ctx = await calcContext();
  const totals = remaining.length
    ? computeTotals(remaining.map(lineFromRow), { ...ctx, orderDiscountPaise: order.discount_paise })
    : { subtotalPaise: 0, discountPaise: 0, taxPaise: 0, totalPaise: 0 };

  await transaction(async () => {
    const now = nowIso();
    await run('UPDATE order_items SET removed_at=?, qty=0, line_total_paise=0, tax_paise=0 WHERE id=?', [now, orderItemId]);
    await run('UPDATE orders SET subtotal_paise=?, discount_paise=?, tax_paise=?, total_paise=?, payment_status=?, status=?, updated_at=?, version=version+1 WHERE id=?', [
      totals.subtotalPaise,
      Math.min(totals.discountPaise, totals.subtotalPaise),
      totals.taxPaise,
      totals.totalPaise,
      paymentStatusFor(totals.totalPaise, order.paid_paise, order.refunded_paise),
      remaining.length ? order.status : 'cancelled',
      now,
      order.id,
    ]);
    await run('INSERT INTO order_events (id, order_id, type, data_json, actor_id, actor_name, created_at) VALUES (?,?,?,?,?,?,?)', [
      uuid(),
      order.id,
      'item_cancelled',
      JSON.stringify({ name: item.name, qty: item.qty, reason }),
      actor.id,
      actor.name,
      now,
    ]);
    await enqueueOrder(order.id);
  });

  await logAudit({ businessId: order.business_id, actor, action: 'order.item.cancel', entityType: 'order', entityId: order.id, details: { item: item.name, qty: item.qty, reason } });
  return (await getOrder(order.id))!;
}

export async function cancelOrder(orderId: string, reason: string, actor: AuthUser): Promise<void> {
  const order = await getOrder(orderId);
  if (!order) throw new Error('Order not found.');
  if (order.status === 'cancelled') return;
  await transaction(async () => {
    const now = nowIso();
    await run('UPDATE orders SET status=?, updated_at=?, version=version+1 WHERE id=?', ['cancelled', now, orderId]);
    await reverseInventory(orderId, actor, reason || 'Order cancelled');
    await addEvent(orderId, 'cancelled', actor, { reason });
    await enqueueOrder(orderId);
  });
  await logAudit({ businessId: order.business_id, actor, action: 'order.cancel', entityType: 'order', entityId: orderId, details: { reason } });
}

export async function refundOrder(orderId: string, amountPaise: number, reason: string, actor: AuthUser): Promise<void> {
  const order = await getOrder(orderId);
  if (!order) throw new Error('Order not found.');
  const refundable = order.paid_paise - order.refunded_paise;
  if (amountPaise <= 0) throw new Error('Refund amount must be greater than zero.');
  if (amountPaise > refundable) throw new Error('Refund is more than the amount collected.');

  const refunded = order.refunded_paise + amountPaise;
  await transaction(async () => {
    const paymentId = uuid();
    await run(
      `INSERT INTO payments (id, order_id, business_id, amount_paise, method, reference, status, created_by, created_at, sync_status, idempotency_key, note)
       VALUES (?,?,?,?,'refund',?,'refunded',?,?,'pending',?,?)`,
      [paymentId, orderId, order.business_id, -amountPaise, reason, actor.id, nowIso(), `refund:${paymentId}`, reason],
    );
    await run('UPDATE orders SET refunded_paise=?, payment_status=?, updated_at=?, version=version+1 WHERE id=?', [
      refunded,
      paymentStatusFor(order.total_paise, order.paid_paise, refunded),
      nowIso(),
      orderId,
    ]);
    await addEvent(orderId, 'refund', actor, { amountPaise, reason });
    await enqueueOrder(orderId);
  });
  await logAudit({ businessId: order.business_id, actor, action: 'order.refund', entityType: 'order', entityId: orderId, details: { amountPaise, reason } });
}

export async function markPrinted(orderId: string): Promise<void> {
  await run('UPDATE orders SET printed_at=? WHERE id=?', [nowIso(), orderId]);
}

export async function saveDraft(label: string, payload: unknown): Promise<string> {
  const business = await requireBusiness();
  const id = uuid();
  await run('INSERT INTO order_drafts (id, business_id, label, payload, created_at) VALUES (?,?,?,?,?)', [
    id,
    business.id,
    label,
    JSON.stringify(payload),
    nowIso(),
  ]);
  return id;
}

export async function listDrafts(): Promise<{ id: string; label: string | null; payload: string; created_at: string }[]> {
  return all('SELECT id, label, payload, created_at FROM order_drafts ORDER BY created_at DESC LIMIT 30');
}

export async function deleteDraft(id: string): Promise<void> {
  await run('DELETE FROM order_drafts WHERE id = ?', [id]);
}
