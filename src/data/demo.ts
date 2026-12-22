import { all, first, nowIso, run, transaction } from '@/db/client';
import { addDays, istDate } from '@/lib/dates';
import { computeTotals } from '@/lib/gst';
import { secureToken, uuid } from '@/lib/ids';
import { requireBusiness, setSetting, SETTING_KEYS } from './settings';

/**
 * Demo data is only written when the user explicitly turns on demo mode during
 * setup. Production data never contains sample records.
 */

type SeedItem = {
  name: string;
  category: string;
  price: number;
  cost: number;
  gst: number;
  favourite?: boolean;
  description?: string;
};

const CATEGORIES = ['Fries', 'Burgers', 'Sides', 'Beverages'];

const ITEMS: SeedItem[] = [
  { name: 'Classic Salted Fries', category: 'Fries', price: 9000, cost: 2600, gst: 5, favourite: true, description: 'Crispy fries, light salt' },
  { name: 'Peri Peri Fries', category: 'Fries', price: 12000, cost: 3400, gst: 5, favourite: true, description: 'House peri peri seasoning' },
  { name: 'Cheese Loaded Fries', category: 'Fries', price: 15000, cost: 4800, gst: 5, favourite: true, description: 'Cheddar sauce, jalapeno' },
  { name: 'Masala Fries', category: 'Fries', price: 11000, cost: 3100, gst: 5 },
  { name: 'Veg Crunch Burger', category: 'Burgers', price: 14000, cost: 5200, gst: 5, favourite: true },
  { name: 'Paneer Peri Burger', category: 'Burgers', price: 17000, cost: 6600, gst: 5 },
  { name: 'Grilled Cheese Sandwich', category: 'Sides', price: 13000, cost: 4700, gst: 5 },
  { name: 'Cheesy Nuggets (6)', category: 'Sides', price: 12000, cost: 5500, gst: 12 },
  { name: 'Cold Coffee Shake', category: 'Beverages', price: 10000, cost: 3800, gst: 18 },
  { name: 'Lemon Iced Tea', category: 'Beverages', price: 7000, cost: 2200, gst: 18 },
  { name: 'Mineral Water', category: 'Beverages', price: 2000, cost: 800, gst: 18 },
  { name: 'Extra Cheese Dip', category: 'Sides', price: 3000, cost: 900, gst: 5 },
];

const INGREDIENTS: { name: string; unit: string; min: number; cost: number; opening: number }[] = [
  { name: 'Potatoes', unit: 'g', min: 8000, cost: 4, opening: 42000 },
  { name: 'Frying oil', unit: 'ml', min: 3000, cost: 12, opening: 18000 },
  { name: 'Peri peri seasoning', unit: 'g', min: 400, cost: 220, opening: 2200 },
  { name: 'Cheese sauce', unit: 'g', min: 800, cost: 130, opening: 3600 },
  { name: 'Burger buns', unit: 'piece', min: 20, cost: 1200, opening: 90 },
  { name: 'Veg patty', unit: 'piece', min: 20, cost: 2800, opening: 80 },
  { name: 'Paneer patty', unit: 'piece', min: 15, cost: 3600, opening: 45 },
  { name: 'Mayonnaise', unit: 'g', min: 600, cost: 90, opening: 3000 },
  { name: 'Packaging box', unit: 'piece', min: 50, cost: 450, opening: 320 },
  { name: 'Paper cups', unit: 'piece', min: 40, cost: 300, opening: 280 },
  { name: 'Coffee mix', unit: 'g', min: 500, cost: 110, opening: 2400 },
  { name: 'Lemon tea mix', unit: 'g', min: 300, cost: 80, opening: 1500 },
  { name: 'Water bottle', unit: 'piece', min: 24, cost: 800, opening: 120 },
  { name: 'Jalapeno', unit: 'g', min: 200, cost: 160, opening: 900 },
];

const RECIPES: Record<string, { ingredient: string; qty: number }[]> = {
  'Classic Salted Fries': [
    { ingredient: 'Potatoes', qty: 220 },
    { ingredient: 'Frying oil', qty: 30 },
    { ingredient: 'Packaging box', qty: 1 },
  ],
  'Peri Peri Fries': [
    { ingredient: 'Potatoes', qty: 220 },
    { ingredient: 'Frying oil', qty: 30 },
    { ingredient: 'Peri peri seasoning', qty: 9 },
    { ingredient: 'Packaging box', qty: 1 },
  ],
  'Cheese Loaded Fries': [
    { ingredient: 'Potatoes', qty: 240 },
    { ingredient: 'Frying oil', qty: 30 },
    { ingredient: 'Cheese sauce', qty: 70 },
    { ingredient: 'Jalapeno', qty: 15 },
    { ingredient: 'Packaging box', qty: 1 },
  ],
  'Masala Fries': [
    { ingredient: 'Potatoes', qty: 220 },
    { ingredient: 'Frying oil', qty: 30 },
    { ingredient: 'Peri peri seasoning', qty: 6 },
    { ingredient: 'Packaging box', qty: 1 },
  ],
  'Veg Crunch Burger': [
    { ingredient: 'Burger buns', qty: 1 },
    { ingredient: 'Veg patty', qty: 1 },
    { ingredient: 'Mayonnaise', qty: 20 },
    { ingredient: 'Packaging box', qty: 1 },
  ],
  'Paneer Peri Burger': [
    { ingredient: 'Burger buns', qty: 1 },
    { ingredient: 'Paneer patty', qty: 1 },
    { ingredient: 'Peri peri seasoning', qty: 5 },
    { ingredient: 'Mayonnaise', qty: 15 },
    { ingredient: 'Packaging box', qty: 1 },
  ],
  'Grilled Cheese Sandwich': [
    { ingredient: 'Burger buns', qty: 1 },
    { ingredient: 'Cheese sauce', qty: 50 },
    { ingredient: 'Packaging box', qty: 1 },
  ],
  'Cheesy Nuggets (6)': [
    { ingredient: 'Veg patty', qty: 1 },
    { ingredient: 'Cheese sauce', qty: 40 },
    { ingredient: 'Packaging box', qty: 1 },
  ],
  'Cold Coffee Shake': [
    { ingredient: 'Coffee mix', qty: 35 },
    { ingredient: 'Paper cups', qty: 1 },
  ],
  'Lemon Iced Tea': [
    { ingredient: 'Lemon tea mix', qty: 25 },
    { ingredient: 'Paper cups', qty: 1 },
  ],
  'Mineral Water': [{ ingredient: 'Water bottle', qty: 1 }],
  'Extra Cheese Dip': [{ ingredient: 'Cheese sauce', qty: 30 }],
};

function pick<T>(items: T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

export async function isDemoMode(): Promise<boolean> {
  return (await first<{ n: number }>(`SELECT COUNT(*) AS n FROM business_settings WHERE key = ?`, [SETTING_KEYS.DEMO]))?.n
    ? true
    : false;
}

export async function seedDemoData(): Promise<void> {
  const business = await requireBusiness();
  await setSetting(SETTING_KEYS.DEMO, true);

  await transaction(async () => {
    const now = nowIso();
    const businessDate = istDate();

    // Categories
    const categoryIds = new Map<string, string>();
    for (let i = 0; i < CATEGORIES.length; i += 1) {
      const id = uuid();
      categoryIds.set(CATEGORIES[i], id);
      await run('INSERT INTO categories (id, business_id, name, sort_order, active, updated_at) VALUES (?,?,?,?,1,?)', [
        id,
        business.id,
        CATEGORIES[i],
        i + 1,
        now,
      ]);
    }

    // Ingredients
    const ingredientIds = new Map<string, string>();
    for (const ingredient of INGREDIENTS) {
      const id = uuid();
      ingredientIds.set(ingredient.name, id);
      await run(
        'INSERT INTO ingredients (id, business_id, name, unit, stock_milli, min_stock_milli, unit_cost_paise, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
        [id, business.id, ingredient.name, ingredient.unit, ingredient.opening * 1000, ingredient.min * 1000, ingredient.cost, now, now],
      );
      await run(
        `INSERT INTO inventory_movements (id, business_id, ingredient_id, type, qty_milli, unit_cost_paise, value_paise, ref_type, ref_id, note, created_at, sync_status)
         VALUES (?,?,?,'opening',?,?,?,'opening',?,?,?,'pending')`,
        [uuid(), business.id, id, ingredient.opening * 1000, ingredient.cost, ingredient.opening * ingredient.cost, id, 'Opening stock', now],
      );
    }

    // Menu + recipes
    const menuIds = new Map<string, { id: string; price: number; gst: number; name: string }>();
    for (let i = 0; i < ITEMS.length; i += 1) {
      const item = ITEMS[i];
      const id = uuid();
      menuIds.set(item.name, { id, price: item.price, gst: item.gst, name: item.name });
      await run(
        `INSERT INTO menu_items (id, business_id, category_id, name, description, price_paise, cost_paise, gst_rate, is_active, is_favourite, sort_order, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,1,?,?,?,?)`,
        [id, business.id, categoryIds.get(item.category) ?? null, item.name, item.description ?? null, item.price, item.cost, item.gst, item.favourite ? 1 : 0, i + 1, now, now],
      );
      const recipe = RECIPES[item.name];
      if (recipe) {
        const recipeId = uuid();
        await run('INSERT INTO recipes (id, business_id, menu_item_id, active, created_at) VALUES (?,?,?,1,?)', [recipeId, business.id, id, now]);
        for (const line of recipe) {
          await run('INSERT INTO recipe_items (id, recipe_id, ingredient_id, qty_milli) VALUES (?,?,?,?)', [
            uuid(),
            recipeId,
            ingredientIds.get(line.ingredient) ?? '',
            line.qty * 1000,
          ]);
        }
      }
    }

    // Add-ons
    for (const addon of [
      { name: 'Extra peri masala', price: 2000 },
      { name: 'Cheese dip', price: 3000 },
      { name: 'Extra mayo', price: 1500 },
    ]) {
      await run('INSERT INTO add_ons (id, business_id, name, price_paise, active) VALUES (?,?,?,?,1)', [uuid(), business.id, addon.name, addon.price]);
    }

    // Expense categories
    for (const [index, name] of ['Rent', 'Electricity', 'Transportation', 'Repairs', 'Packaging', 'Cleaning', 'Marketing', 'Miscellaneous'].entries()) {
      await run('INSERT INTO expense_categories (id, business_id, name, sort_order, active) VALUES (?,?,?,?,1)', [uuid(), business.id, name, index + 1]);
    }
    const expenseCategoryIds = await all<{ id: string; name: string }>('SELECT id, name FROM expense_categories');
    const expenseCat = (name: string) => expenseCategoryIds.find((row) => row.name === name)?.id ?? null;

    // Suppliers + purchases
    const supplierIds: string[] = [];
    for (const supplier of [
      { name: 'Green Farm Produce', phone: '9876500011' },
      { name: 'Metro Cash & Carry', phone: '9876500022' },
      { name: 'PackWell Supplies', phone: '9876500033' },
    ]) {
      const id = uuid();
      supplierIds.push(id);
      await run('INSERT INTO suppliers (id, business_id, name, phone, active, created_at, updated_at) VALUES (?,?,?,?,1,?,?)', [
        id,
        business.id,
        supplier.name,
        supplier.phone,
        now,
        now,
      ]);
    }

    const adminUser = await first<{ id: string; name: string }>('SELECT id, name FROM users WHERE role = ? LIMIT 1', ['admin']);
    const actorId = adminUser?.id ?? 'demo-admin';
    const actorName = adminUser?.name ?? 'Admin';

    for (let week = 0; week < 3; week += 1) {
      const purchaseDate = addDays(businessDate, -7 * (week + 1));
      const purchaseId = uuid();
      const lines = [
        { name: 'Potatoes', qty: 25000, cost: 4 },
        { name: 'Frying oil', qty: 8000, cost: 12 },
        { name: 'Packaging box', qty: 200, cost: 450 },
        { name: 'Burger buns', qty: 60, cost: 1200 },
      ];
      let total = 0;
      for (const line of lines) {
        total += Math.round((line.qty / 1000) * line.cost);
      }
      await run(
        `INSERT INTO purchases (id, business_id, supplier_id, supplier_name, invoice_no, purchase_date, total_paise, paid_paise, payment_method, status, created_by, created_at, updated_at, sync_status)
         VALUES (?,?,?,?,?,?,?,?,'upi',?,'pending',?,?, 'pending')`,
        [purchaseId, business.id, supplierIds[0], 'Green Farm Produce', `GF-10${week + 1}`, purchaseDate, total, total, 'paid', actorId, now, now],
      );
      for (const line of lines) {
        const ingredientId = ingredientIds.get(line.name)!;
        const lineTotal = Math.round((line.qty / 1000) * line.cost);
        await run('INSERT INTO purchase_items (id, purchase_id, ingredient_id, ingredient_name, qty_milli, unit, unit_cost_paise, total_paise) VALUES (?,?,?,?,?,?,?,?)', [
          uuid(),
          purchaseId,
          ingredientId,
          line.name,
          line.qty,
          'g',
          line.cost,
          lineTotal,
        ]);
        await run(
          `INSERT INTO inventory_movements (id, business_id, ingredient_id, type, qty_milli, unit_cost_paise, value_paise, ref_type, ref_id, note, created_at, sync_status)
           VALUES (?,?,?,'purchase',?,?,?,'purchase',?,?,?, 'pending')`,
          [uuid(), business.id, ingredientId, line.qty, line.cost, lineTotal, purchaseId, 'Weekly purchase', `${purchaseDate}T06:30:00.000Z`],
        );
        await run('UPDATE ingredients SET stock_milli = stock_milli + ? WHERE id = ?', [line.qty, ingredientId]);
      }
    }

    // Expenses
    for (let day = 20; day >= 0; day -= 1) {
      const date = addDays(businessDate, -day);
      if (new Date(`${date}T00:00:00Z`).getUTCDay() === 0) {
        await run(
          `INSERT INTO expenses (id, business_id, category_id, category_name, title, amount_paise, expense_date, payment_method, status, created_by, created_by_name, created_at, sync_status)
           VALUES (?,?,?,?,?,?,?,'cash','approved',?,?,?, 'pending')`,
          [uuid(), business.id, expenseCat('Cleaning'), 'Cleaning', 'Deep clean supplies', 18000, date, actorId, actorName, now],
        );
      }
      if (day % 7 === 0) {
        await run(
          `INSERT INTO expenses (id, business_id, category_id, category_name, title, amount_paise, expense_date, payment_method, status, created_by, created_by_name, created_at, sync_status)
           VALUES (?,?,?,?,?,?,?,'upi','approved',?,?,?, 'pending')`,
          [uuid(), business.id, expenseCat('Transportation'), 'Transportation', 'Cart transport and fuel', 35000, date, actorId, actorName, now],
        );
      }
    }
    // Fixed monthly expenses
    for (const expense of [
      { category: 'Rent', title: 'Cart space rent', amount: 900000 },
      { category: 'Electricity', title: 'Electricity bill', amount: 185000 },
      { category: 'Marketing', title: 'Instagram promotion', amount: 120000 },
    ]) {
      await run(
        `INSERT INTO expenses (id, business_id, category_id, category_name, title, amount_paise, expense_date, payment_method, status, created_by, created_by_name, created_at, sync_status)
         VALUES (?,?,?,?,?,?,?,'upi','approved',?,?,?, 'pending')`,
        [uuid(), business.id, expenseCat(expense.category), expense.category, expense.title, expense.amount, `${businessDate.slice(0, 7)}-01`, actorId, actorName, now],
      );
    }

    // Employees, attendance and salary
    const employeeRows = [
      { name: 'Ravi Kumar', designation: 'Cook', salary: 1800000, phone: '9876511111' },
      { name: 'Sana Sheikh', designation: 'Counter staff', salary: 1600000, phone: '9876522222' },
    ];
    const employeeIds: string[] = [];
    for (let i = 0; i < employeeRows.length; i += 1) {
      const employee = employeeRows[i];
      const id = uuid();
      employeeIds.push(id);
      await run(
        `INSERT INTO employees (id, business_id, name, phone, designation, joined_on, monthly_salary_paise, daily_wage_paise, active, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,0,1,?,?)`,
        [id, business.id, employee.name, employee.phone, employee.designation, addDays(businessDate, -180), employee.salary, now, now],
      );
      for (let day = 13; day >= 0; day -= 1) {
        const date = addDays(businessDate, -day);
        const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
        const status = weekday === 1 ? 'leave' : Math.random() < 0.1 ? 'absent' : 'present';
        await run('INSERT OR IGNORE INTO attendance (id, business_id, employee_id, date, status, created_at) VALUES (?,?,?,?,?,?)', [
          uuid(),
          business.id,
          id,
          date,
          status,
          now,
        ]);
      }
    }
    const lastMonth = addDays(`${businessDate.slice(0, 7)}-01`, -1).slice(0, 7);
    await run(
      `INSERT INTO salary_records (id, business_id, employee_id, period, type, base_paise, advances_paise, deductions_paise, net_paise, paid_on, status, created_by, created_at, sync_status)
       VALUES (?,?,?,?,'salary',?,?,0,?,?,'paid',?,?,'pending')`,
      [uuid(), business.id, employeeIds[0], lastMonth, 1800000, 200000, 1600000, `${lastMonth}-28`, actorId, now],
    );
    await run(
      `INSERT INTO salary_records (id, business_id, employee_id, period, type, base_paise, advances_paise, deductions_paise, net_paise, paid_on, status, created_by, created_at, sync_status)
       VALUES (?,?,?,?,'advance',0,0,0,500000,?,'paid',?,?,'pending')`,
      [uuid(), business.id, employeeIds[1], `${businessDate.slice(0, 7)}-10`, businessDate, actorId, now],
    );

    // Customers
    const customerRows = [
      { name: 'Aarav Mehta', phone: '9000011111' },
      { name: 'Priya Nair', phone: '9000022222' },
      { name: 'Imran Ali', phone: '9000033333' },
    ];
    const customerIds: string[] = [];
    for (const customer of customerRows) {
      const id = uuid();
      customerIds.push(id);
      await run('INSERT INTO customers (id, business_id, name, phone, created_at, updated_at) VALUES (?,?,?,?,?,?)', [id, business.id, customer.name, customer.phone, now, now]);
    }

    // Orders across 21 days
    const itemList = Array.from(menuIds.values());
    let invoiceSeq = 1;
    for (let day = 20; day >= 0; day -= 1) {
      const date = addDays(businessDate, -day);
      const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
      const isWeekend = weekday === 0 || weekday === 6;
      const orderCount = day === 0 ? randomInt(6, 9) : isWeekend ? randomInt(18, 24) : randomInt(12, 18);
      for (let index = 0; index < orderCount; index += 1) {
        const tokenNo = index + 1;
        const orderId = uuid();
        const lineCount = randomInt(1, 3);
        const lines: { item: { id: string; price: number; gst: number; name: string }; qty: number }[] = [];
        for (let l = 0; l < lineCount; l += 1) {
          lines.push({ item: pick(itemList), qty: randomInt(1, 2) });
        }
        const totals = computeTotals(
          lines.map((line) => ({
            menuItemId: line.item.id,
            name: line.item.name,
            qty: line.qty,
            unitPricePaise: line.item.price,
            gstRate: line.item.gst,
          })),
          { gstEnabled: false, inclusive: false },
        );
        const hour = randomInt(11, 21);
        const minute = randomInt(0, 59);
        const createdAt = new Date(`${date}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00.000Z`);
        createdAt.setTime(createdAt.getTime() - 330 * 60 * 1000);
        const createdIso = createdAt.toISOString();
        const isToday = day === 0;
        const status = isToday
          ? index < 3
            ? pick(['open', 'preparing', 'ready'] as const)
            : 'completed'
          : index % 23 === 0
            ? 'cancelled'
            : 'completed';
        const workflow = index % 4 === 0 ? 'postpaid' : 'immediate';
        const paid = status === 'completed' ? totals.totalPaise : workflow === 'immediate' ? totals.totalPaise : 0;
        const paymentStatus = paid >= totals.totalPaise ? 'paid' : paid > 0 ? 'partially_paid' : 'pending';
        const customerId = index % 6 === 0 ? pick(customerIds) : null;
        const invoiceNo = status === 'completed' ? `FRZ/${date.replace(/-/g, '').slice(2)}/${String(invoiceSeq).padStart(4, '0')}` : null;
        if (status === 'completed') invoiceSeq += 1;

        await run(
          `INSERT INTO orders (id, business_id, device_id, token_no, business_date, status, payment_status, workflow, subtotal_paise, discount_paise, tax_paise, total_paise, paid_paise, refunded_paise, customer_id, invoice_no, qr_token, created_by, created_by_name, created_at, updated_at, closed_at, sync_status, idempotency_key, version, printed_at)
           VALUES (?,?,?,?,?,?,?,?,?,0,?,?,?,0,?,?,?,?,?,?,?,?,'synced',?,1,?)`,
          [
            orderId,
            business.id,
            'demo-device',
            tokenNo,
            date,
            status,
            paymentStatus,
            workflow,
            totals.subtotalPaise,
            totals.taxPaise,
            totals.totalPaise,
            paid,
            customerId,
            invoiceNo,
            secureToken(16),
            actorId,
            actorName,
            createdIso,
            createdIso,
            status === 'completed' ? createdIso : null,
            `demo:${orderId}`,
            status === 'completed' ? createdIso : null,
          ],
        );

        for (let l = 0; l < lines.length; l += 1) {
          const line = lines[l];
          const calc = totals.lines[l];
          await run(
            `INSERT INTO order_items (id, order_id, menu_item_id, name, qty, unit_price_paise, discount_paise, gst_rate, line_total_paise, tax_paise, created_at)
             VALUES (?,?,?,?,?,?,0,?,?,?,?)`,
            [uuid(), orderId, line.item.id, line.item.name, line.qty, line.item.price, line.item.gst, calc.totalPaise, calc.taxPaise, createdIso],
          );
        }

        await run('INSERT INTO order_events (id, order_id, type, data_json, actor_id, actor_name, created_at) VALUES (?,?,\'created\',?,?,?,?)', [
          uuid(),
          orderId,
          JSON.stringify({ workflow }),
          actorId,
          actorName,
          createdIso,
        ]);

        if (paid > 0) {
          const paymentId = uuid();
          await run(
            `INSERT INTO payments (id, order_id, business_id, amount_paise, method, status, created_by, created_at, sync_status, idempotency_key)
             VALUES (?,?,?,?,?,'captured',?,?,'synced',?)`,
            [paymentId, orderId, business.id, paid, index % 3 === 0 ? 'upi' : 'cash', actorId, createdIso, `demo-payment:${paymentId}`],
          );
        }

        if (invoiceNo) {
          await run(
            `INSERT INTO invoices (id, business_id, order_id, invoice_no, token_no, total_paise, taxable_paise, tax_paise, issued_at, status, immutable, last_printed_at)
             VALUES (?,?,?,?,?,?,?,?,?,'issued',1,?)`,
            [uuid(), business.id, orderId, invoiceNo, tokenNo, totals.totalPaise, totals.totalPaise - totals.taxPaise, totals.taxPaise, createdIso, createdIso],
          );
        }

        if (status === 'completed' || status === 'ready' || status === 'preparing') {
          const used = new Map<string, number>();
          for (const line of lines) {
            const recipe = RECIPES[line.item.name];
            if (!recipe) continue;
            for (const component of recipe) {
              used.set(component.ingredient, (used.get(component.ingredient) ?? 0) + component.qty * line.qty * 1000);
            }
          }
          for (const [ingredientName, qtyMilli] of used) {
            const ingredientId = ingredientIds.get(ingredientName);
            const ingredient = INGREDIENTS.find((row) => row.name === ingredientName);
            if (!ingredientId || !ingredient) continue;
            const value = Math.round((qtyMilli / 1000) * ingredient.cost);
            await run(
              `INSERT INTO inventory_movements (id, business_id, ingredient_id, type, qty_milli, unit_cost_paise, value_paise, ref_type, ref_id, note, created_at, sync_status)
               VALUES (?,?,?,'sale',?,?,?,'order',?,'Sold with order',?,'synced')`,
              [uuid(), business.id, ingredientId, -qtyMilli, ingredient.cost, -value, orderId, createdIso],
            );
            await run('UPDATE ingredients SET stock_milli = stock_milli - ? WHERE id = ?', [qtyMilli, ingredientId]);
          }
        }
      }
    }

    // Wastage examples
    for (let i = 0; i < 4; i += 1) {
      const date = addDays(businessDate, -i * 3);
      const ingredient = pick(INGREDIENTS);
      const qty = randomInt(300, 1200);
      const ingredientId = ingredientIds.get(ingredient.name)!;
      await run(
        `INSERT INTO inventory_movements (id, business_id, ingredient_id, type, qty_milli, unit_cost_paise, value_paise, ref_type, ref_id, note, created_at, sync_status)
         VALUES (?,?,?,'wastage',?,?,?,'manual',?,?,?,'pending')`,
        [uuid(), business.id, ingredientId, -qty, ingredient.cost, -Math.round((qty / 1000) * ingredient.cost), uuid(), 'Spoiled during prep', `${date}T09:00:00.000Z`],
      );
      await run('UPDATE ingredients SET stock_milli = stock_milli - ? WHERE id = ?', [qty, ingredientId]);
    }

    // Demo restock so the menu does not show every item as out of stock after
    // three weeks of simulated sales. This also gives Purchases real rows.
    const purchaseId = uuid();
    let purchaseTotal = 0;
    const restockDate = businessDate;
    for (const ingredient of INGREDIENTS) {
      const id = ingredientIds.get(ingredient.name)!;
      const qty = Math.max(ingredient.opening, ingredient.min * 4);
      const total = qty * ingredient.cost;
      purchaseTotal += total;
      await run(
        `INSERT INTO inventory_movements (id, business_id, ingredient_id, type, qty_milli, unit_cost_paise, value_paise, ref_type, ref_id, note, created_at, sync_status)
         VALUES (?,?,?,'purchase',?,?,?,'purchase',?,?,?,'pending')`,
        [uuid(), business.id, id, qty * 1000, ingredient.cost, total, purchaseId, 'Demo restock', now],
      );
      await run('UPDATE ingredients SET stock_milli = stock_milli + ? WHERE id = ?', [qty * 1000, id]);
      await run(
        'INSERT INTO purchase_items (id, purchase_id, ingredient_id, ingredient_name, qty_milli, unit, unit_cost_paise, total_paise) VALUES (?,?,?,?,?,?,?,?)',
        [uuid(), purchaseId, id, ingredient.name, qty * 1000, ingredient.unit, ingredient.cost, total],
      );
    }
    await run(
      `INSERT INTO purchases (id, business_id, supplier_name, invoice_no, purchase_date, total_paise, paid_paise, payment_method, status, notes, created_at, updated_at, sync_status)
       VALUES (?,?,?,?,?,?,?,'cash','paid','Demo restock',?,?,'pending')`,
      [purchaseId, business.id, 'Demo supplier', 'DEMO-RESTOCK', restockDate, purchaseTotal, purchaseTotal, now, now],
    );

    await run('UPDATE gst_settings SET next_invoice_no = ? WHERE business_id = ?', [invoiceSeq, business.id]);
    await run('UPDATE token_reservations SET next_no = block_end + 1 WHERE business_id = ?', [business.id]);
  });
}

export async function clearDemoData(): Promise<void> {
  const business = await requireBusiness();
  const tables = [
    'order_events',
    'order_item_additions',
    'order_items',
    'payments',
    'invoices',
    'orders',
    'inventory_movements',
    'purchase_items',
    'purchases',
    'expenses',
    'salary_records',
    'attendance',
    'employees',
    'customers',
    'recipe_items',
    'recipes',
    'menu_items',
    'categories',
    'ingredients',
    'suppliers',
    'add_ons',
    'token_reservations',
    'audit_logs',
  ];
  await transaction(async () => {
    for (const table of tables) {
      await run(`DELETE FROM ${table}`);
    }
  });
  await run('DELETE FROM business_settings WHERE business_id = ? AND key = ?', [business.id, SETTING_KEYS.DEMO]);
}
