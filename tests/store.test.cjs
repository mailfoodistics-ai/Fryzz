/**
 * Store coverage test for FRYZ.
 *
 * Runs the real data modules against the in-memory store the app ships
 * (src/db/engine.ts) and calls the read and write paths of every module: the
 * demo data, the reports, analytics, stock, staff, expenses and the kitchen
 * flow. It fails when a module uses SQL that the store cannot run.
 *
 * Run: node tests/store.test.cjs
 */
const path = require('path');
const fs = require('fs');
const Module = require('module');
const ts = require('typescript');

const root = path.join(__dirname, '..');

require.extensions['.ts'] = (module, filename) => {
  const source = fs.readFileSync(filename, 'utf8');
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  module._compile(output, filename);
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

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === '@/data/auth' || request === './auth') return authShim;
  if (request === '@/lib/ids' || request === '../lib/ids') return idsShim;
  if (request.startsWith('@/')) return originalLoad.call(this, path.join(root, 'src', request.slice(2)), parent, isMain);
  return originalLoad.call(this, request, parent, isMain);
};

const db = require('@/db/client');
const { MIGRATIONS } = require('@/db/migrations');
const settings = require('@/data/settings');
const demo = require('@/data/demo');
const analytics = require('@/data/analytics');
const reports = require('@/data/reports');
const menu = require('@/data/menu');
const inventory = require('@/data/inventory');
const employees = require('@/data/employees');
const expenses = require('@/data/expenses');
const customers = require('@/data/customers');
const kitchenFlow = require('@/data/kitchenFlow');
const kitchen = require('@/data/kitchen');
const orders = require('@/data/orders');
const audit = require('@/data/audit');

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

async function call(name, work) {
  try {
    const value = await work();
    check(name, true);
    return value;
  } catch (error) {
    check(name, false, `(${String(error.message).slice(0, 160)})`);
    return null;
  }
}

const actor = { id: 'user-admin', name: 'Owner', role: 'admin', businessId: 'biz-1', permissions: [] };

async function main() {
  for (const migration of MIGRATIONS) db.exec(migration);
  console.log('Schema built in the in-memory store.');

  const business = await settings.createBusiness({ name: 'FRYZ', cartName: 'FRYZ' });
  check('createBusiness works', !!business.id);
  await call('requireBusiness reads the shop', () => settings.requireBusiness());
  await call('setSetting stores a value', () => settings.setSetting('demo_marker', 'yes'));
  check('getSetting reads it back', (await settings.getSetting('demo_marker', null)) === 'yes');
  await call('getGstSettings', () => settings.getGstSettings());
  await call('getUpiSettings', () => settings.getUpiSettings());
  await call('getPrinterSettings', () => settings.getPrinterSettings());
  await call('listSettings', () => settings.listSettings());

  await call('seedDemoData fills the cart', () => demo.seedDemoData());
  const counts = {
    orders: (await db.all("SELECT COUNT(*) AS n FROM orders"))[0].n,
    items: (await db.all("SELECT COUNT(*) AS n FROM order_items"))[0].n,
    menu: (await db.all("SELECT COUNT(*) AS n FROM menu_items"))[0].n,
    staff: (await db.all("SELECT COUNT(*) AS n FROM employees"))[0].n,
  };
  console.log(`  Demo data: ${JSON.stringify(counts)}`);
  check('demo data has orders, items, menu and staff', counts.orders > 0 && counts.items > 0 && counts.menu > 0 && counts.staff > 0);

  const today = new Date().toISOString().slice(0, 10);
  const from = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);

  await call('analytics.rangeSummary', () => analytics.rangeSummary(from, today));
  await call('analytics.dailySalesSeries', () => analytics.dailySalesSeries(from, today));
  await call('analytics.hourlySales', () => analytics.hourlySales(today));
  await call('analytics.bestSellers', () => analytics.bestSellers(from, today));
  await call('analytics.slowSellers', () => analytics.slowSellers(from, today));
  await call('analytics.openOrderStats', () => analytics.openOrderStats());
  await call('analytics.forecastNextDay', () => analytics.forecastNextDay());
  await call('analytics.productForecast', () => analytics.productForecast(from, today));
  await call('analytics.productPerformance', () => analytics.productPerformance(from, today));
  await call('analytics.weekdayPerformance', () => analytics.weekdayPerformance(from, today));
  await call('analytics.wastageSummary', () => analytics.wastageSummary(from, today));
  await call('analytics.ingredientsForDate', () => analytics.ingredientsForDate(today));

  const reportKeys = [...fs.readFileSync(path.join(root, 'src/data/reports.ts'), 'utf8').matchAll(/case '([a-z_]+)':/g)].map((match) => match[1]);
  console.log(`  Report kinds: ${reportKeys.join(', ')}`);
  for (const key of reportKeys) {
    await call(`reports.buildReport ${key}`, () => reports.buildReport(key, from, today));
  }

  await call('menu.listCategories', () => menu.listCategories());
  await call('menu.listMenuItems', () => menu.listMenuItems());
  await call('menu.listAddOns', () => menu.listAddOns());
  await call('inventory.listIngredients', () => inventory.listIngredients());
  await call('inventory.lowStockIngredients', () => inventory.lowStockIngredients());
  await call('inventory.stockValuation', () => inventory.stockValuation());
  await call('inventory.listSuppliers', () => inventory.listSuppliers());
  await call('inventory.listPurchases', () => inventory.listPurchases());
  await call('inventory.ingredientConsumption', () => inventory.ingredientConsumption(from, today));
  await call('employees.listEmployees', () => employees.listEmployees());
  await call('employees.salarySummary', () => employees.salarySummary(from, today));
  await call('expenses.listExpenses', () => expenses.listExpenses({}));
  await call('expenses.listExpenseCategories', () => expenses.listExpenseCategories());
  await call('expenses.ensureExpenseCategories', () => expenses.ensureExpenseCategories());
  await call('expenses.expenseSummary', () => expenses.expenseSummary(from, today));
  await call('customers.listCustomers', () => customers.listCustomers());
  await call('kitchenFlow.liveTokens', () => kitchenFlow.liveTokens());
  await call('kitchenFlow.kitchenBoard', () => kitchenFlow.kitchenBoard());
  await call('kitchenFlow.serveTokens', () => kitchenFlow.serveTokens());
  await call('kitchenFlow.billTokens', () => kitchenFlow.billTokens());
  await call('kitchenFlow.kitchenDemand', () => kitchenFlow.kitchenDemand());
  await call('kitchen.kitchenBoard', () => kitchen.kitchenBoard());
  await call('kitchen.portionProgressByItem', () => kitchen.portionProgressByItem());
  await call('kitchen.kitchenQueue', () => kitchen.kitchenQueue());
  await call('kitchen.handoverHistory', () => kitchen.handoverHistory(from, today));
  await call('orders.activeOrders', () => orders.activeOrders());
  await call('orders.activeOrderItems', () => orders.activeOrderItems());
  await call('orders.historyOrders', () => orders.historyOrders({ from, to: today }));
  await call('orders.listOrders search', () => orders.listOrders({ search: 'Fries' }));
  await call('audit.listAudit', () => audit.listAudit(20));

  // Writes through the app paths.
  const customerId = await call('customers.saveCustomer', () => customers.saveCustomer({ name: 'Test Guest', phone: '9999999999' }));
  check('saved customer can be read', !!(await customers.listCustomers()).find((row) => row.id === customerId));
  const staffId = await call('employees.saveEmployee', () =>
    employees.saveEmployee({ name: 'Ravi', designation: 'Cook', monthlySalaryPaise: 1500000, dailyWagePaise: 0 }),
  );
  if (staffId) {
    await call('employees.markAttendance upsert', async () => {
      await employees.markAttendance(staffId, today, 'present', 'on time');
      await employees.markAttendance(staffId, today, 'half_day', 'left early');
    });
    const todayRows = await employees.attendanceForDate(today);
    check('one attendance row per day (upsert)', todayRows.filter((row) => row.employee_id === staffId).length === 1, JSON.stringify(todayRows.length));
  }
  const ingredient = await call('inventory.saveIngredient', () =>
    inventory.saveIngredient({ name: 'Cheese', unit: 'g', unitCostPaise: 50, openingStockMilli: 500000 }),
  );
  if (ingredient) {
    await call('inventory.adjustStock', () => inventory.adjustStock({ ingredientId: ingredient, deltaMilli: 100000, type: 'adjustment', note: 'count' }));
    await call('inventory.listMovements', () => inventory.listMovements(ingredient));
  }
  await call('expenses.createExpense', () =>
    expenses.createExpense({ title: 'Milk', amountPaise: 45000, expenseDate: today, categoryId: null, paymentMethod: 'cash', actor }),
  );

  await call('demo.clearDemoData empties the cart', () => demo.clearDemoData());
  const left = (await db.all('SELECT COUNT(*) AS n FROM orders'))[0].n;
  check('no orders left after the demo clear', left === 0, `orders ${left}`);

  console.log(`\nResult: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((error) => {
  console.error('Test run crashed:', error);
  process.exit(1);
});
