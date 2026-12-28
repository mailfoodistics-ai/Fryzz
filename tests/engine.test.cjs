/**
 * Headless engine tests for FRYZ.
 * Runs the real TypeScript data modules (kitchen, orders, tokens, gst) against
 * in-memory SQLite through node:sqlite, with small shims for React Native parts.
 *
 * Run: node tests/engine.test.cjs
 */
const path = require('path');
const fs = require('fs');
const Module = require('module');
const ts = require('typescript');
const { DatabaseSync } = require('node:sqlite');

const root = path.join(__dirname, '..');

// The app has no SQLite any more. By default the tests still use node:sqlite as
// the reference; set FRYZ_ENGINE=memory to run the same checks against the
// in-memory store the app ships.
const useMemory = process.env.FRYZ_ENGINE === 'memory';
let sqlite;
if (useMemory) {
  require.extensions['.ts'] = (module, filename) => {
    const source = fs.readFileSync(filename, 'utf8');
    const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
    module._compile(output, filename);
  };
  const { SqlDatabase } = require('../src/db/engine.ts');
  const memory = new SqlDatabase();
  sqlite = {
    exec: (sql) => memory.exec(sql),
    prepare: (sql) => ({
      all: (...params) => memory.all(sql, params),
      get: (...params) => memory.get(sql, params),
      run: (...params) => {
        const result = memory.run(sql, params);
        return { changes: result.changes, lastInsertRowid: result.lastInsertRowId };
      },
    }),
  };
  console.log('Engine: in-memory store (src/db/engine.ts)');
} else {
  sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  console.log('Engine: node:sqlite (reference)');
}

const dbShim = {
  all: async (sql, params = []) => sqlite.prepare(sql).all(...params),
  first: async (sql, params = []) => sqlite.prepare(sql).get(...params) ?? null,
  run: async (sql, params = []) => {
    const result = sqlite.prepare(sql).run(...params);
    return { changes: Number(result.changes), lastInsertRowId: Number(result.lastInsertRowid) };
  },
  transaction: async (work) => {
    sqlite.exec('BEGIN');
    try {
      const result = await work();
      sqlite.exec('COMMIT');
      return result;
    } catch (error) {
      sqlite.exec('ROLLBACK');
      throw error;
    }
  },
  nowIso: () => new Date().toISOString(),
};

const authShim = {
  getDeviceId: async () => 'device-1',
  getDeviceSlot: async () => 0,
};

let idCounter = 0;
const idsShim = {
  uuid: () => `00000000-0000-4000-8000-${String(++idCounter).padStart(12, '0')}`,
  secureToken: () => `qr${String(++idCounter).padStart(14, '0')}`,
  randomSalt: () => 'salt',
  hashPin: async () => 'hash',
};

require.extensions['.ts'] = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  module._compile(output, filename);
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === '@/db/client' || request === './client') return dbShim;
  if (request === '@/data/auth' || request === './auth') return authShim;
  if (request === '@/lib/ids' || request === '../lib/ids') return idsShim;
  if (request.startsWith('@/')) return originalLoad.call(this, path.join(root, 'src', request.slice(2)), parent, isMain);
  return originalLoad.call(this, request, parent, isMain);
};

const { MIGRATIONS } = require('@/db/migrations');
const { computeTotals } = require('@/lib/gst');
const orders = require('@/data/orders');
const kitchen = require('@/data/kitchen');
const settings = require('@/data/settings');
const inventory = require('@/data/inventory');
const menu = require('@/data/menu');

let passed = 0;
let failed = 0;
function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  PASS  ${name}`);
  } else {
    failed += 1;
    console.log(`  FAIL  ${name} ${detail}`);
  }
}
async function expectError(name, work, pattern) {
  try {
    await work();
    check(name, false, '(no error thrown)');
  } catch (error) {
    check(name, pattern.test(String(error.message)), `(got: ${error.message})`);
  }
}

const actor = { id: 'user-admin', name: 'Owner', role: 'admin', businessId: 'biz-1', permissions: [] };

async function main() {
  for (const sql of MIGRATIONS) sqlite.exec(sql);
  console.log(`Schema: ${MIGRATIONS.length} migrations applied on a fresh database.`);

  // Business + settings + device
  const now = new Date().toISOString();
  sqlite.prepare('INSERT INTO businesses (id, name, created_at, updated_at) VALUES (?,?,?,?)').run('biz-1', 'FRYZ', now, now);
  sqlite.prepare('INSERT INTO gst_settings (business_id, enabled, inclusive, next_invoice_no) VALUES (?,0,0,1)').run('biz-1');
  sqlite.prepare("INSERT INTO devices (id, business_id, name, created_at) VALUES ('device-1','biz-1','Test phone',?)").run(now);

  // Ingredients, menu, recipes
  const potatoId = await inventory.saveIngredient({ name: 'Potatoes', unit: 'g', minStockMilli: 1000000, unitCostPaise: 4, openingStockMilli: 10000000 });
  const oilId = await inventory.saveIngredient({ name: 'Oil', unit: 'ml', minStockMilli: 100000, unitCostPaise: 12, openingStockMilli: 5000000 });
  const cupId = await inventory.saveIngredient({ name: 'Cup', unit: 'piece', minStockMilli: 10000, unitCostPaise: 300, openingStockMilli: 1000000 });
  const catId = await menu.saveCategory({ name: 'Fries' });
  const friesId = await menu.saveMenuItem({ name: 'Peri Peri Fries', categoryId: catId, pricePaise: 12000, costPaise: 3400, gstRate: 5, prepMinutes: 6, batchCapacity: 4 });
  const coffeeId = await menu.saveMenuItem({ name: 'Cold Coffee', categoryId: catId, pricePaise: 10000, costPaise: 3800, gstRate: 18, prepMinutes: 3, batchCapacity: 2 });
  await inventory.saveRecipe(friesId, [{ ingredientId: potatoId, qtyMilli: 220000 }, { ingredientId: oilId, qtyMilli: 30000 }]);
  await inventory.saveRecipe(coffeeId, [{ ingredientId: cupId, qtyMilli: 1000 }]);

  const stockOf = async (id) => (await inventory.listIngredients()).find((row) => row.id === id).stock_milli;
  const friesLine = (qty) => ({ menuItemId: friesId, name: 'Peri Peri Fries', qty, unitPricePaise: 12000, gstRate: 5 });
  const coffeeLine = (qty) => ({ menuItemId: coffeeId, name: 'Cold Coffee', qty, unitPricePaise: 10000, gstRate: 18 });

  console.log('\nScenario 1: multiple tokens with overlapping items -> aggregated demand');
  const t1 = await orders.createOrder({ lines: [friesLine(2), coffeeLine(1)], workflow: 'postpaid', actor });
  const t2 = await orders.createOrder({ lines: [friesLine(3)], workflow: 'postpaid', actor });
  const t3 = await orders.createOrder({ lines: [friesLine(1)], workflow: 'postpaid', actor });
  check('tokens are sequential and unique', t1.token_no === 1 && t2.token_no === 2 && t3.token_no === 3, `got ${t1.token_no},${t2.token_no},${t3.token_no}`);
  let board = await kitchen.kitchenBoard();
  let friesDemand = board.demand.find((row) => row.menu_item_id === friesId);
  check('fries demand = 6', friesDemand.needed === 6, `got ${friesDemand?.needed}`);
  check('batch suggestion: capacity 4, 2 batches, 4 next', friesDemand.suggested_batches === 2 && friesDemand.suggested_batch_qty === 4, JSON.stringify(friesDemand));
  check('coffee demand = 1', board.demand.find((row) => row.menu_item_id === coffeeId).needed === 1);

  console.log('\nScenario 2: prepare batch and allocate to multiple tokens');
  await expectError('cannot allocate before preparing', () => kitchen.allocatePortions({ orderItemId: board.items.find((i) => i.order_id === t1.id && i.menu_item_id === friesId).order_item_id, qty: 1, actor }), /Only 0 prepared/);
  const batchId = await kitchen.prepareBatch({ menuItemId: friesId, qty: 6, actor });
  board = await kitchen.kitchenBoard();
  check('prepared available = 6', board.demand.find((row) => row.menu_item_id === friesId).prepared_available === 6);
  check('suggestion clears after preparing', board.demand.find((row) => row.menu_item_id === friesId).suggested_batches === 0);
  const itemOf = (b, orderId, menuItemId) => b.items.find((i) => i.order_id === orderId && i.menu_item_id === menuItemId).order_item_id;
  await kitchen.allocatePortions({ orderItemId: itemOf(board, t1.id, friesId), qty: 2, actor });
  await kitchen.allocatePortions({ orderItemId: itemOf(board, t2.id, friesId), qty: 3, actor });
  await kitchen.allocatePortions({ orderItemId: itemOf(board, t3.id, friesId), qty: 1, actor });
  await expectError('cannot allocate more than prepared', () => kitchen.allocatePortions({ orderItemId: itemOf(board, t2.id, friesId), qty: 1, actor }), /needs only 0|Only 0|not active/);
  board = await kitchen.kitchenBoard();
  check('prepared free = 0 after allocation', board.demand.find((row) => row.menu_item_id === friesId).prepared_available === 0);
  check('t2 shows 3 allocated', board.items.find((i) => i.order_item_id === itemOf(board, t2.id, friesId)).allocated_qty === 3);

  console.log('\nScenario 3: partial handover removes only handed items');
  const ids = {
    t1fries: itemOf(board, t1.id, friesId),
    t1coffee: itemOf(board, t1.id, coffeeId),
    t2fries: itemOf(board, t2.id, friesId),
    t3fries: itemOf(board, t3.id, friesId),
  };
  const t1FriesPortions = sqlite.prepare("SELECT id FROM kitchen_portions WHERE order_item_id = ? AND status='allocated'").all(ids.t1fries);
  await kitchen.handoverOrderItem(ids.t1fries, actor);
  board = await kitchen.kitchenBoard();
  check('token 1 fries handed = 2', sqlite.prepare("SELECT SUM(qty) AS n FROM kitchen_portions WHERE order_item_id = ? AND status='handed_over'").get(ids.t1fries).n === 2);
  check('token 1 coffee still queued', board.items.some((i) => i.order_id === t1.id && i.menu_item_id === coffeeId));
  check('fries demand now 4 (t2 3 + t3 1)', board.demand.find((row) => row.menu_item_id === friesId).needed === 4);
  check('handed fries line leaves the board rows', !board.items.some((i) => i.order_item_id === ids.t1fries));
  await expectError('handover is not repeated', () => kitchen.handoverPortion(t1FriesPortions[0].id, actor), /already handed/);
  await kitchen.prepareBatch({ menuItemId: coffeeId, qty: 1, actor });
  board = await kitchen.kitchenBoard();
  await kitchen.allocatePortions({ orderItemId: ids.t1coffee, qty: 1, actor });
  await kitchen.handoverOrderItem(ids.t1coffee, actor);
  board = await kitchen.kitchenBoard();
  check('token 1 fully handed -> leaves kitchen queue', !board.items.some((i) => i.order_id === t1.id));
  check('token 2 and 3 still queued', board.items.some((i) => i.order_id === t2.id) && board.items.some((i) => i.order_id === t3.id));

  console.log('\nScenario 4 & 5: complete token -> leaves Live Orders, stays in History');
  const potatoBefore = await stockOf(potatoId);
  const oilBefore = await stockOf(oilId);
  await orders.closeOrder(t2.id, actor);
  const potatoAfter = await stockOf(potatoId);
  check('stock deducted once on completion: potatoes 3 x 220 g', potatoBefore - potatoAfter === 3 * 220000, `delta ${potatoBefore - potatoAfter}`);
  check('stock deducted once: oil 3 x 30 ml', oilBefore - (await stockOf(oilId)) === 3 * 30000);
  const firstInvoice = (await orders.getOrder(t2.id)).invoice_no;
  await orders.closeOrder(t2.id, actor);
  check('closing twice is safe and keeps one invoice', (await orders.getOrder(t2.id)).invoice_no === firstInvoice);
  // Direct duplicate deduction attempt must be ignored by the ledger unique index.
  await orders.deductInventory(t2.id, actor);
  check('duplicate inventory deduction is blocked', (await stockOf(potatoId)) === potatoAfter, 'stock changed twice');
  const active = await orders.activeOrders();
  check('completed token 2 not active', !active.some((o) => o.id === t2.id));
  const history = await orders.historyOrders({});
  check('completed token 2 in History', history.some((o) => o.id === t2.id && o.invoice_no));
  check('history search by item name finds token 2', (await orders.historyOrders({ search: 'Peri' })).some((o) => o.id === t2.id));

  console.log('\nScenario 6: add items to an open token -> demand updates, no new token');
  const tokensBefore = sqlite.prepare('SELECT COUNT(*) AS n FROM orders').get().n;
  board = await kitchen.kitchenBoard();
  const t3Item = ids.t3fries;
  await orders.appendItems(t3.id, [friesLine(2)], actor);
  const tokensAfter = sqlite.prepare('SELECT COUNT(*) AS n FROM orders').get().n;
  check('no new token created', tokensBefore === tokensAfter);
  board = await kitchen.kitchenBoard();
  check('token 3 remaining demand now 3 (1 existing + 2 added)', board.items.find((i) => i.order_item_id === t3Item).qty === 3);

  console.log('\nScenario 7: cancel an item/order updates demand and stock rules');
  const t4 = await orders.createOrder({ lines: [friesLine(2), coffeeLine(1)], workflow: 'postpaid', actor });
  const potatoBeforeItemCancel = await stockOf(potatoId);
  const demandBeforeCancel = (await kitchen.kitchenBoard()).demand.find((row) => row.menu_item_id === friesId).needed;
  const friesItemOfT4 = (await orders.orderItems(t4.id)).find((item) => item.menu_item_id === friesId);
  const afterItemCancel = await orders.cancelOrderItem(friesItemOfT4.id, 'Customer changed mind', actor);
  const demandAfterCancel = (await kitchen.kitchenBoard()).demand.find((row) => row.menu_item_id === friesId)?.needed ?? 0;
  check('cancelled item leaves kitchen demand', demandBeforeCancel - demandAfterCancel === 2, `${demandBeforeCancel} -> ${demandAfterCancel}`);
  check('cancelled item does not touch stock before completion', (await stockOf(potatoId)) === potatoBeforeItemCancel);
  check('order total recalculated after item cancel', afterItemCancel.total_paise === 10000, `total ${afterItemCancel.total_paise}`);
  // Immediate sale then cancel: stock goes back exactly once.
  const t5 = await orders.createOrder({ lines: [friesLine(2)], workflow: 'immediate', payment: { method: 'cash', amountPaise: 24000 }, actor });
  const potatoAfterImmediate = await stockOf(potatoId);
  check('immediate sale deducts stock once', potatoBeforeItemCancel - potatoAfterImmediate === 2 * 220000, `delta ${potatoBeforeItemCancel - potatoAfterImmediate}`);
  await orders.cancelOrder(t5.id, 'Customer left', actor);
  await orders.cancelOrder(t5.id, 'Duplicate tap', actor);
  check('cancelled order restores its ingredients once', (await stockOf(potatoId)) === potatoBeforeItemCancel, `stock ${await stockOf(potatoId)} vs ${potatoBeforeItemCancel}`);
  check('cancelled order leaves kitchen demand', !(await orders.activeOrders()).some((o) => o.id === t5.id));

  console.log('\nScenario 8: stock is not deducted twice (handover and reprints do not touch stock)');
  const potatoBeforeHandoverOnly = await stockOf(potatoId);
  board = await kitchen.kitchenBoard();
  const remainingT3 = ids.t3fries;
  check('token 3 now has one merged line of 3 fries', board.items.find((i) => i.order_item_id === remainingT3).qty === 3);
  // Token 3 has 1 portion already allocated from the first batch. Prepare and
  // allocate 2 more, hand over all 3; stock must not move on handover.
  await kitchen.prepareBatch({ menuItemId: friesId, qty: 2, actor });
  await kitchen.allocatePortions({ orderItemId: remainingT3, qty: 2, actor });
  await kitchen.handoverOrderItem(remainingT3, actor);
  check('handover does not change ingredient stock', (await stockOf(potatoId)) === potatoBeforeHandoverOnly);
  await orders.closeOrder(t3.id, actor);
  check('completion deducts 3 more portions once', potatoBeforeHandoverOnly - (await stockOf(potatoId)) === 3 * 220000);

  console.log('\nWastage of prepared food');
  const potatoBeforeWaste = await stockOf(potatoId);
  const wasteBatch = await kitchen.prepareBatch({ menuItemId: friesId, qty: 2, actor });
  await kitchen.wastePrepared({ batchId: wasteBatch, qty: 1, reason: 'Dropped', actor });
  check('wastage deducts ingredients for 1 portion', potatoBeforeWaste - (await stockOf(potatoId)) === 220000);
  const wasteRows = sqlite.prepare("SELECT COUNT(*) AS n FROM inventory_movements WHERE type='wastage' AND ref_type='kitchen_waste'").get().n;
  check('wastage recorded as separate kitchen_waste movements (one per ingredient)', wasteRows === 2, `movements ${wasteRows}`);
  await expectError('cannot waste more than free portions', () => kitchen.wastePrepared({ batchId: wasteBatch, qty: 5, reason: 'x', actor }), /Only 1/);
  await kitchen.wastePrepared({ batchId: wasteBatch, qty: 1, reason: 'Dropped', actor });
  const wasteRowsAgain = sqlite.prepare("SELECT COUNT(*) AS n FROM inventory_movements WHERE type='wastage' AND ref_type='kitchen_waste'").get().n;
  check('a second waste action deducts again (separate ledger row)', wasteRowsAgain === 4, `movements ${wasteRowsAgain}`);
  check('total wastage stock = 2 portions', potatoBeforeWaste - (await stockOf(potatoId)) === 2 * 220000);
  await expectError('no more free portions after full wastage', () => kitchen.wastePrepared({ batchId: wasteBatch, qty: 1, reason: 'x', actor }), /Only 0/);

  console.log('\nGST and money checks');
  const inclusive = computeTotals([{ menuItemId: 'a', name: 'Fries', qty: 1, unitPricePaise: 10500, gstRate: 5 }], { gstEnabled: true, inclusive: true });
  check('inclusive 5% on 105.00 -> taxable 100.00, tax 5.00', inclusive.taxablePaise === 10000 && inclusive.taxPaise === 500 && inclusive.totalPaise === 10500, JSON.stringify(inclusive.taxBreakup));
  const mixed = computeTotals(
    [{ menuItemId: 'a', name: 'Fries', qty: 2, unitPricePaise: 12000, gstRate: 5 }, { menuItemId: 'b', name: 'Coffee', qty: 1, unitPricePaise: 10000, gstRate: 18 }],
    { gstEnabled: true, inclusive: false, orderDiscountPaise: 1000 },
  );
  check('mixed GST rates taxed per line', mixed.taxBreakup.length === 2 && mixed.taxBreakup[0].rate === 5 && mixed.taxBreakup[1].rate === 18);
  check('discount reduces total exactly', mixed.subtotalPaise === 34000 && mixed.discountPaise === 1000);

  console.log('\nNo local sync queue');
  // The cloud rows carry each change, so a write must not leave work behind.
  const queued = sqlite.prepare('SELECT COUNT(*) AS n FROM sync_queue').get().n;
  check('a write leaves nothing in a local queue', queued === 0, `queue ${queued}`);
  const dupes = sqlite.prepare("SELECT entity_type, entity_id, COUNT(*) AS n FROM sync_queue GROUP BY entity_type, entity_id HAVING n > 1").all();
  check('queue has one entry per entity (changes collapsed)', dupes.length === 0, JSON.stringify(dupes));

  console.log(`\nResult: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((error) => {
  console.error('Test run crashed:', error);
  process.exit(1);
});
