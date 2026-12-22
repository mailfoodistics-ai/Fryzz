/**
 * FRYZ Cloudflare Worker.
 *
 * Endpoints:
 *   GET  /api/health                     - liveness check
 *   POST /api/devices/register           - register a phone with the admin setup key
 *   POST /api/tokens/reserve             - reserve an offline token block
 *   POST /api/sync/push                  - idempotent upload from a device
 *   GET  /api/orders?date=YYYY-MM-DD     - admin reporting feed for a day
 *   GET  /o/:qrToken                     - public customer order page (no login)
 *
 * Auth: Authorization: Bearer <device token>. Only the SHA-256 hash is stored.
 * Idempotency: order and payment primary keys plus idempotency keys make
 * repeated uploads safe. Kitchen records are upserted by id.
 */

type Env = {
  DB: D1Database;
  SETUP_KEY?: string;
  PUBLIC_BASE_URL?: string;
};

type D1Result<T = unknown> = { results?: T[]; success: boolean; meta?: { changes?: number } };
type D1Statement = {
  bind(...values: unknown[]): D1Statement;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
};
type D1Database = {
  prepare(query: string): D1Statement;
  batch(statements: D1Statement[]): Promise<D1Result[]>;
};

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'content-type,authorization,x-setup-key',
  'access-control-allow-methods': 'GET,POST,OPTIONS',
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...CORS } });
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

async function authenticate(request: Request, env: Env): Promise<{ deviceId: string; businessId: string } | null> {
  const header = request.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return null;
  const hash = await sha256(token);
  const device = await env.DB.prepare('SELECT id, business_id FROM devices WHERE token_hash = ?').bind(hash).first<{ id: string; business_id: string }>();
  if (!device) return null;
  return { deviceId: device.id, businessId: device.business_id };
}

async function readJson<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });

    try {
      if (url.pathname === '/api/health') {
        const row = await env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>();
        return json({ ok: row?.ok === 1, service: 'fryz-api', time: new Date().toISOString() });
      }

      if (url.pathname === '/api/devices/register' && request.method === 'POST') {
        return await registerDevice(request, env);
      }

      if (url.pathname.startsWith('/o/') && request.method === 'GET') {
        return await publicOrderPage(url.pathname.split('/')[2] ?? '', env);
      }

      const auth = await authenticate(request, env);
      if (!auth) return json({ error: 'Unauthorized' }, 401);

      if (url.pathname === '/api/tokens/reserve' && request.method === 'POST') {
        const body = await readJson<{ businessDate?: string; size?: number }>(request);
        if (!body?.businessDate) return json({ error: 'businessDate required' }, 400);
        const size = Math.min(500, Math.max(10, Number(body.size) || 100));
        const max = await env.DB.prepare('SELECT MAX(block_end) AS max_end FROM token_blocks WHERE business_id = ? AND business_date = ?')
          .bind(auth.businessId, body.businessDate)
          .first<{ max_end: number | null }>();
        const start = (max?.max_end ?? 0) + 1;
        const end = start + size - 1;
        await env.DB.prepare('INSERT INTO token_blocks (id, business_id, device_id, business_date, block_start, block_end) VALUES (?,?,?,?,?,?)')
          .bind(crypto.randomUUID(), auth.businessId, auth.deviceId, body.businessDate, start, end)
          .run();
        return json({ start, end });
      }

      if (url.pathname === '/api/sync/push' && request.method === 'POST') {
        return await pushChanges(request, env, auth);
      }

      if (url.pathname === '/api/orders' && request.method === 'GET') {
        const date = url.searchParams.get('date') ?? new Date().toISOString().slice(0, 10);
        const orders = await env.DB.prepare('SELECT id, token_no, status, payment_status, total_paise, paid_paise, created_at FROM orders WHERE business_id = ? AND business_date = ? ORDER BY token_no')
          .bind(auth.businessId, date)
          .all();
        return json({ date, orders: orders.results ?? [] });
      }

      return json({ error: 'Not found' }, 404);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : 'Server error' }, 500);
    }
  },
};

async function registerDevice(request: Request, env: Env): Promise<Response> {
  const setupKey = request.headers.get('x-setup-key') ?? '';
  if (!env.SETUP_KEY || setupKey !== env.SETUP_KEY) return json({ error: 'Invalid setup key' }, 401);
  const body = await readJson<{ businessId: string; name: string; platform?: string; model?: string }>(request);
  if (!body?.businessId || !body?.name) return json({ error: 'businessId and name required' }, 400);
  const token = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
  const hash = await sha256(token);
  const deviceId = crypto.randomUUID();
  await env.DB.prepare('INSERT INTO devices (id, business_id, name, platform, model, token_hash, created_at) VALUES (?,?,?,?,?,?,?)')
    .bind(deviceId, body.businessId, body.name, body.platform ?? 'android', body.model ?? null, hash, new Date().toISOString())
    .run();
  return json({ deviceId, token });
}

type Change = {
  queueId: string;
  entityType: string;
  entityId: string;
  op: string;
  payload: Record<string, unknown> | null;
};

async function pushChanges(request: Request, env: Env, auth: { deviceId: string; businessId: string }): Promise<Response> {
  const body = await readJson<{ deviceId?: string; changes?: Change[] }>(request);
  if (!Array.isArray(body?.changes)) return json({ error: 'changes required' }, 400);

  const accepted: string[] = [];
  const rejected: { queueId: string; reason: string }[] = [];

  for (const change of body.changes.slice(0, 50)) {
    try {
      const payload = change.payload ?? {};
      if (change.entityType === 'order') {
        const order = payload.order as Record<string, unknown> | undefined;
        if (!order?.id) throw new Error('Order payload missing id.');
        const existing = await env.DB.prepare('SELECT id, version, total_paise, status FROM orders WHERE id = ?').bind(order.id).first<{ version: number; total_paise: number; status: string }>();
        const incomingVersion = Number(order.version ?? 1);
        if (existing && existing.version > incomingVersion) {
          throw new Error('conflict: server has a newer version of this order.');
        }
        if (existing && existing.status === 'completed' && Number(order.total_paise) !== existing.total_paise && order.status === 'completed') {
          throw new Error('conflict: a completed bill is immutable. Send an adjustment instead.');
        }
        const statements: D1Statement[] = [];
        statements.push(
          env.DB.prepare(
            `INSERT INTO orders (id, business_id, device_id, token_no, business_date, status, payment_status, workflow, subtotal_paise, discount_paise, tax_paise, total_paise, paid_paise, refunded_paise, customer_name, notes, invoice_no, qr_token, created_by, created_by_name, created_at, updated_at, closed_at, idempotency_key, version)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
             ON CONFLICT(id) DO UPDATE SET
               status=excluded.status, payment_status=excluded.payment_status, subtotal_paise=excluded.subtotal_paise, discount_paise=excluded.discount_paise,
               tax_paise=excluded.tax_paise, total_paise=excluded.total_paise, paid_paise=excluded.paid_paise, refunded_paise=excluded.refunded_paise,
               notes=excluded.notes, invoice_no=excluded.invoice_no, updated_at=excluded.updated_at, closed_at=excluded.closed_at, version=excluded.version`,
          ).bind(
            order.id, auth.businessId, order.device_id ?? auth.deviceId, order.token_no, order.business_date, order.status, order.payment_status, order.workflow ?? null,
            order.subtotal_paise ?? 0, order.discount_paise ?? 0, order.tax_paise ?? 0, order.total_paise ?? 0, order.paid_paise ?? 0, order.refunded_paise ?? 0,
            order.customer_name ?? null, order.notes ?? null, order.invoice_no ?? null, order.qr_token, order.created_by ?? null, order.created_by_name ?? null,
            order.created_at, order.updated_at ?? order.created_at, order.closed_at ?? null, order.idempotency_key ?? `order:${order.id}`, incomingVersion,
          ),
        );
        for (const item of (payload.items as Record<string, unknown>[] | undefined) ?? []) {
          statements.push(
            env.DB.prepare(
              `INSERT INTO order_items (id, order_id, menu_item_id, name, qty, unit_price_paise, discount_paise, gst_rate, line_total_paise, tax_paise, variant_name, addons_json, notes, created_at, removed_at)
               VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
               ON CONFLICT(id) DO UPDATE SET qty=excluded.qty, line_total_paise=excluded.line_total_paise, tax_paise=excluded.tax_paise, removed_at=excluded.removed_at, notes=excluded.notes`,
            ).bind(
              item.id, order.id, item.menu_item_id, item.name, item.qty, item.unit_price_paise, item.discount_paise ?? 0, item.gst_rate ?? 0, item.line_total_paise,
              item.tax_paise ?? 0, item.variant_name ?? null, item.addons_json ?? null, item.notes ?? null, item.created_at, item.removed_at ?? null,
            ),
          );
        }
        for (const payment of (payload.payments as Record<string, unknown>[] | undefined) ?? []) {
          statements.push(
            env.DB.prepare(
              `INSERT INTO payments (id, order_id, business_id, amount_paise, method, reference, status, created_by, created_at, idempotency_key, note)
               VALUES (?,?,?,?,?,?,?,?,?,?,?)
               ON CONFLICT(id) DO NOTHING`,
            ).bind(
              payment.id, order.id, auth.businessId, payment.amount_paise, payment.method, payment.reference ?? null, payment.status,
              payment.created_by ?? null, payment.created_at, payment.idempotency_key ?? `payment:${payment.id}`, payment.note ?? null,
            ),
          );
        }
        await env.DB.batch(statements);
      } else if (change.entityType === 'kitchen_batch') {
        await env.DB.prepare(
          `INSERT INTO kitchen_batches (id, business_id, business_date, menu_item_id, item_name, qty, wasted_qty, note, created_by, created_at)
           VALUES (?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET wasted_qty=excluded.wasted_qty`,
        )
          .bind(
            payload.id, auth.businessId, payload.businessDate ?? new Date().toISOString().slice(0, 10), payload.menuItemId, payload.itemName ?? '',
            payload.qty ?? 0, payload.wastedQty ?? 0, payload.note ?? null, null, new Date().toISOString(),
          )
          .run();
      } else if (change.entityType === 'kitchen_portion') {
        await env.DB.prepare(
          `INSERT INTO kitchen_portions (id, business_id, batch_id, order_id, order_item_id, menu_item_id, item_name, qty, status, allocated_at, handed_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET status=excluded.status, handed_at=excluded.handed_at`,
        )
          .bind(
            payload.id, auth.businessId, payload.batchId ?? '', payload.orderId ?? '', payload.orderItemId ?? '', payload.menuItemId ?? '', payload.itemName ?? '',
            payload.qty ?? 0, payload.status ?? 'allocated', new Date().toISOString(), payload.status === 'handed_over' ? new Date().toISOString() : null,
          )
          .run();
      } else if (change.entityType === 'kitchen_waste') {
        await env.DB.prepare('INSERT INTO kitchen_waste (id, business_id, batch_id, qty, reason, created_by, created_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING')
          .bind(payload.id ?? change.entityId, auth.businessId, payload.batchId ?? '', payload.qty ?? 0, payload.reason ?? null, null, new Date().toISOString())
          .run();
      } else if (change.entityType === 'expense') {
        const row = payload as Record<string, unknown>;
        await env.DB.prepare(
          `INSERT INTO expenses (id, business_id, title, amount_paise, expense_date, category_name, payment_method, created_at) VALUES (?,?,?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET title=excluded.title, amount_paise=excluded.amount_paise, category_name=excluded.category_name`,
        )
          .bind(row.id, auth.businessId, row.title, row.amount_paise, row.expense_date, row.category_name ?? null, row.payment_method ?? null, row.created_at ?? new Date().toISOString())
          .run();
      } else if (change.entityType === 'purchase') {
        const row = payload as Record<string, unknown>;
        await env.DB.prepare(
          `INSERT INTO purchases (id, business_id, supplier_name, purchase_date, total_paise, created_at) VALUES (?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET total_paise=excluded.total_paise`,
        )
          .bind(row.id, auth.businessId, row.supplier_name ?? null, row.purchase_date, row.total_paise, row.created_at ?? new Date().toISOString())
          .run();
      } else if (change.entityType === 'salary') {
        const row = payload as Record<string, unknown>;
        await env.DB.prepare(
          `INSERT INTO salary_records (id, business_id, employee_id, period, net_paise, created_at) VALUES (?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET net_paise=excluded.net_paise`,
        )
          .bind(row.id, auth.businessId, row.employee_id ?? '', row.period ?? '', row.net_paise ?? 0, row.created_at ?? new Date().toISOString())
          .run();
      }
      // Unknown entity types are accepted and logged only.
      await env.DB.prepare('INSERT OR REPLACE INTO sync_log (id, business_id, device_id, entity_type, entity_id, op, payload, received_at) VALUES (?,?,?,?,?,?,?,?)')
        .bind(crypto.randomUUID(), auth.businessId, auth.deviceId, change.entityType, change.entityId, change.op, JSON.stringify(payload), new Date().toISOString())
        .run();
      accepted.push(change.queueId);
    } catch (error) {
      rejected.push({ queueId: change.queueId, reason: error instanceof Error ? error.message : 'Rejected' });
    }
  }

  await env.DB.prepare('UPDATE devices SET last_sync_at = ? WHERE id = ?').bind(new Date().toISOString(), auth.deviceId).run();
  return json({ accepted, rejected });
}

/** Public customer page. Never exposes customer contact details or internal ids. */
async function publicOrderPage(qrToken: string, env: Env): Promise<Response> {
  if (!/^[a-f0-9]{16,64}$/i.test(qrToken)) return html(errorPage('Invalid order link'), 404);
  const order = await env.DB.prepare(
    `SELECT o.id, o.token_no, o.status, o.payment_status, o.workflow, o.subtotal_paise, o.discount_paise, o.tax_paise, o.total_paise, o.paid_paise, o.invoice_no,
            o.business_date, o.created_at, o.closed_at, b.name AS business_name, b.cart_name, b.address, b.landmark, b.maps_url, b.phone
     FROM orders o LEFT JOIN businesses b ON b.id = o.business_id WHERE o.qr_token = ?`,
  )
    .bind(qrToken)
    .first<Record<string, unknown>>();
  if (!order) return html(errorPage('Order not found'), 404);

  const items = await env.DB.prepare('SELECT name, qty, unit_price_paise, line_total_paise, tax_paise, variant_name FROM order_items WHERE order_id = ? AND removed_at IS NULL ORDER BY created_at')
    .bind(order.id)
    .all<Record<string, unknown>>();
  const closed = order.status === 'completed' || order.status === 'cancelled';
  const body = closed ? closedBill(order, items.results ?? []) : openTokenHtml(order, items.results ?? []);
  return html(page(order, body));
}

function money(paise: unknown): string {
  return `₹${(Number(paise ?? 0) / 100).toFixed(2)}`;
}

function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] ?? char));
}

function page(order: Record<string, unknown>, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Order ${esc(order.token_no)} · ${esc(order.cart_name ?? order.business_name ?? 'FRYZ')}</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #F7F6F2; color: #202321; font-family: Inter, -apple-system, Roboto, Arial, sans-serif; }
  .wrap { max-width: 460px; margin: 0 auto; padding: 20px 16px 40px; }
  .brand { display: flex; align-items: center; gap: 10px; margin-bottom: 18px; }
  .mark { width: 40px; height: 40px; border-radius: 12px; background: #E5A13A; display: flex; align-items: center; justify-content: center; font-weight: 800; }
  .card { background: #fff; border: 1px solid #E3E1DA; border-radius: 16px; padding: 18px; margin-bottom: 12px; }
  .token { font-size: 56px; font-weight: 800; line-height: 1; margin: 6px 0; }
  .meta { color: #747872; font-size: 12px; }
  .row { display: flex; justify-content: space-between; gap: 12px; padding: 8px 0; border-bottom: 1px dashed #E3E1DA; font-size: 14px; }
  .row:last-child { border-bottom: 0; }
  .row.total { font-weight: 700; font-size: 17px; border-bottom: 0; padding-top: 12px; }
  .pill { display: inline-block; padding: 3px 10px; border-radius: 999px; font-size: 11px; font-weight: 600; background: #EEEDE8; color: #202321; text-transform: uppercase; letter-spacing: .4px; }
  .ok { background: #DDEBE3; color: #27845B; } .warn { background: #F7E7CE; color: #B97920; } .err { background: #F5DEDE; color: #C74747; }
  .btn { display: block; text-align: center; padding: 13px; border-radius: 12px; background: #202321; color: #fff; text-decoration: none; font-weight: 600; margin-top: 10px; }
  h1 { font-size: 20px; margin: 0; } h2 { font-size: 15px; margin: 0 0 8px; }
</style></head><body><div class="wrap">
  <div class="brand"><div class="mark">F</div><div><div style="font-weight:800;letter-spacing:1.5px">FRYZ</div><div class="meta">${esc(order.cart_name ?? order.business_name ?? '')}</div></div></div>
  ${body}
</div></body></html>`;
}

function openTokenHtml(order: Record<string, unknown>, items: Record<string, unknown>[]): string {
  const rows = items
    .map((item) => `<div class="row"><span>${esc(item.qty)} × ${esc(item.name)}${item.variant_name ? ` (${esc(item.variant_name)})` : ''}</span><span>${money(item.line_total_paise)}</span></div>`)
    .join('');
  const paid = Number(order.paid_paise ?? 0);
  const total = Number(order.total_paise ?? 0);
  const paymentPill = paid >= total && total > 0 ? '<span class="pill ok">Paid</span>' : paid > 0 ? '<span class="pill warn">Part paid</span>' : '<span class="pill warn">Payment pending</span>';
  return `<div class="card" style="text-align:center">
    <div class="meta" style="letter-spacing:2px">TOKEN</div>
    <div class="token">${esc(order.token_no)}</div>
    <span class="pill">${esc(String(order.status).toUpperCase())}</span>
  </div>
  <div class="card">
    <h2>Your order</h2>
    <div class="meta" style="margin-bottom:6px">Live total. It updates when items are added.</div>
    ${rows || '<div class="meta">No items yet.</div>'}
    <div class="row total"><span>Total</span><span>${money(order.total_paise)}</span></div>
    <div class="row" style="border-bottom:0"><span>Payment</span>${paymentPill}</div>
  </div>
  <div class="card">
    <h2>Pickup from</h2>
    <div>${esc(order.address ?? '')}${order.landmark ? `, ${esc(order.landmark)}` : ''}</div>
    ${order.maps_url ? `<a class="btn" href="${esc(order.maps_url)}" target="_blank" rel="noopener">Open in Google Maps</a>` : ''}
  </div>
  <div class="meta" style="text-align:center">Refresh this page to see new items. No app or login needed.</div>`;
}

function closedBill(order: Record<string, unknown>, items: Record<string, unknown>[]): string {
  const rows = items
    .map((item) => `<div class="row"><span>${esc(item.qty)} × ${esc(item.name)}${item.variant_name ? ` (${esc(item.variant_name)})` : ''}</span><span>${money(Number(item.line_total_paise) - Number(item.tax_paise ?? 0))}</span></div>`)
    .join('');
  const tax = Number(order.tax_paise ?? 0);
  const cancelled = order.status === 'cancelled';
  return `<div class="card" style="text-align:center">
    <div class="meta" style="letter-spacing:2px">${cancelled ? 'ORDER CANCELLED' : 'FINAL BILL'}</div>
    <div class="token" style="font-size:40px">${esc(order.token_no)}</div>
    <span class="pill ${cancelled ? 'err' : 'ok'}">${esc(String(order.status).toUpperCase())}</span>
  </div>
  <div class="card">
    <div class="row"><span>Invoice</span><span>${esc(order.invoice_no ?? '—')}</span></div>
    <div class="row"><span>Date</span><span>${esc(order.business_date)}</span></div>
    ${rows}
    <div class="row"><span>Subtotal</span><span>${money(order.subtotal_paise)}</span></div>
    ${Number(order.discount_paise ?? 0) > 0 ? `<div class="row"><span>Discount</span><span>-${money(order.discount_paise)}</span></div>` : ''}
    ${tax > 0 ? `<div class="row"><span>GST</span><span>${money(tax)}</span></div>` : ''}
    <div class="row total"><span>Total</span><span>${money(order.total_paise)}</span></div>
    <div class="row" style="border-bottom:0"><span>Payment status</span><span class="pill ${String(order.payment_status) === 'paid' ? 'ok' : 'warn'}">${esc(String(order.payment_status).replace('_', ' '))}</span></div>
  </div>
  <div class="card">
    <h2>${esc(order.cart_name ?? order.business_name ?? 'FRYZ')}</h2>
    <div class="meta">${esc(order.address ?? '')}${order.landmark ? `, ${esc(order.landmark)}` : ''}</div>
    ${order.phone ? `<div class="meta">${esc(order.phone)}</div>` : ''}
    ${order.maps_url ? `<a class="btn" href="${esc(order.maps_url)}" target="_blank" rel="noopener">Open in Google Maps</a>` : ''}
  </div>
  <div style="text-align:center;font-weight:600;margin-top:8px">Thank you! Visit again.</div>`;
}

function errorPage(message: string): string {
  return `<!doctype html><html><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>FRYZ</title></head><body style="font-family:Inter,Arial,sans-serif;background:#F7F6F2;color:#202321;padding:40px 20px;text-align:center"><h1 style="color:#E5A13A">FRYZ</h1><p>${esc(message)}</p></body></html>`;
}

function html(body: string, status = 200): Response {
  return new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', ...CORS } });
}
