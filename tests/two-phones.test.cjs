/**
 * Two-phone check: an order made on the waiter phone must reach the kitchen.
 *
 * The test uses two in-memory databases. It makes an order on phone A, sends
 * its rows through the same row writer that the cloud pull uses, then asks the
 * kitchen board on phone B for its tokens.
 *
 * Run: node tests/two-phones.test.cjs
 */
const path = require('path');
const fs = require('fs');
const Module = require('module');
const ts = require('typescript');
const { DatabaseSync } = require('node:sqlite');

const root = path.join(__dirname, '..');

require.extensions['.ts'] = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  module._compile(output, filename);
};

function makePhone(name) {
  const sql = new DatabaseSync(':memory:');
  const db = {
    all: async (statement, params = []) => sql.prepare(statement).all(...params),
    first: async (statement, params = []) => sql.prepare(statement).get(...params) ?? null,
    run: async (statement, params = []) => {
      const result = sql.prepare(statement).run(...params);
      return { changes: Number(result.changes), lastInsertRowId: Number(result.lastInsertRowid) };
    },
    transaction: async (work) => {
      sql.exec('BEGIN');
      try {
        const result = await work();
        sql.exec('COMMIT');
        return result;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    },
    nowIso: () => new Date().toISOString(),
  };
  return { name, sql, db };
}

const phones = { A: makePhone('waiter'), B: makePhone('kitchen') };
let active = phones.A.db;

const dbShim = {
  all: (...args) => active.all(...args),
  first: (...args) => active.first(...args),
  run: (...args) => active.run(...args),
  transaction: (...args) => active.transaction(...args),
  nowIso: () => new Date().toISOString(),
  onLocalWrite: () => () => undefined,
  withoutWriteSignal: (work) => work(),
  pendingWrites: () => 0,
  markWritesPushed: () => undefined,
};

const supabaseShim = {
  isSupabaseConfigured: () => false,
  supabase: { from: () => { throw new Error('No cloud in this test.'); }, auth: { getSession: async () => ({ data: {} }) } },
};

const authShim = {
  getDeviceId: async () => 'device-1',
  getDeviceSlot: async () => 0,
  effectivePermissions: async () => [],
};

const idsShim = {
  uuid: () => 'id-' + Math.random().toString(16).slice(2),
  secureToken: () => 'qr' + Math.random().toString(16).slice(2),
  randomSalt: () => 'salt',
  hashPin: async () => 'hash',
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === '@/db/client' || request === './client') return dbShim;
  if (request === '@/data/auth' || request === './auth') return authShim;
  if (request === '@/lib/supabase') return supabaseShim;
  if (request === '@/lib/ids' || request === '../lib/ids' || request === './ids') return idsShim;
  if (request === 'expo-crypto') return { digestStringAsync: async () => 'hash', randomUUID: () => 'uuid' };
  if (request === 'expo-secure-store') return { getItemAsync: async () => null, setItemAsync: async () => undefined };
  if (request === 'expo-constants') return { default: { expoConfig: { extra: {} } } };
  if (request.startsWith('@/')) return originalLoad.call(this, path.join(root, 'src', request.slice(2)), parent, isMain);
  return originalLoad.call(this, request, parent, isMain);
};

const { MIGRATIONS } = require('@/db/migrations');
const { applySharedRow } = require('@/sync/supabaseSnapshot');
const orders = require('@/data/orders');
const flow = require('@/data/kitchenFlow');

let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
  if (ok) {
    passed += 1;
    console.log(`  PASS  ${name}`);
  } else {
    failed += 1;
    console.log(`  FAIL  ${name} ${detail}`);
  }
}

function seed(phone, businessId) {
  for (const sql of MIGRATIONS) phone.sql.exec(sql);
  const now = new Date().toISOString();
  phone.sql
    .prepare('INSERT INTO businesses (id, name, created_at, updated_at) VALUES (?,?,?,?)')
    .run(businessId, 'FRYZ', now, now);
  phone.sql.prepare('INSERT INTO gst_settings (business_id, enabled, inclusive, next_invoice_no) VALUES (?,0,0,1)').run(businessId);
  phone.sql.prepare("INSERT INTO devices (id, business_id, name, created_at) VALUES ('device-1','biz-A','Test phone',?)").run(now);
}

/** The row as the cloud carries it: no phone-only columns. */
function cloudRow(phone, table, id) {
  const row = phone.sql.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
  if (!row) return null;
  const copy = { ...row };
  delete copy.sync_status;
  delete copy.last_sync_at;
  return copy;
}

async function main() {
  seed(phones.A, 'biz-A');
  seed(phones.B, 'biz-B');

  const actor = { id: 'user-waiter', name: 'Waiter', role: 'waiter', businessId: 'biz-A', permissions: [] };
  const order = await orders.createOrder({
    lines: [{ menuItemId: 'menu-1', name: 'Peri Peri Fries', qty: 2, unitPricePaise: 12000, gstRate: 5 }],
    workflow: 'postpaid',
    actor,
  });
  check('waiter phone made an open token', order.status === 'open', `got ${order.status}`);

  const orderRow = cloudRow(phones.A, 'orders', order.id);
  const itemRows = phones.A.sql.prepare('SELECT * FROM order_items WHERE order_id = ?').all(order.id).map((row) => {
    const copy = { ...row };
    delete copy.sync_status;
    return copy;
  });
  check('the order has at least one item row', itemRows.length > 0, `got ${itemRows.length}`);

  // Phone B is the kitchen. It gets the rows from the cloud, one by one.
  active = phones.B.db;
  const ordersOk = await applySharedRow('orders', orderRow, 'biz-B');
  check('kitchen phone wrote the order row', ordersOk === true);
  for (const row of itemRows) {
    const ok = await applySharedRow('order_items', row, 'biz-B');
    check(`kitchen phone wrote the item row (${row.name})`, ok === true);
  }

  const tokens = await flow.liveTokens();
  check('the open token is on the kitchen phone', tokens.some((token) => token.id === order.id), `tokens ${tokens.length}`);
  const board = await flow.kitchenBoard();
  check('the kitchen board shows the token', board.some((token) => token.id === order.id), `board ${board.length}`);
  const mine = board.find((token) => token.id === order.id);
  check('the token asks to make 2 items', mine?.makeQty === 2, `got ${mine?.makeQty}`);
  check('the order_row kept the shop of the kitchen phone', phones.B.sql.prepare('SELECT business_id FROM orders WHERE id = ?').get(order.id).business_id === 'biz-B');

  console.log(`\nResult: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
