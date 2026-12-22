import { all, first, nowIso, run, transaction } from '@/db/client';
import { uuid } from '@/lib/ids';
import type { AuthUser } from './auth';
import { requireBusiness } from './settings';

export type Ingredient = {
  id: string;
  business_id: string;
  name: string;
  sku: string | null;
  unit: string;
  stock_milli: number;
  min_stock_milli: number;
  unit_cost_paise: number;
  supplier_id: string | null;
  created_at: string;
  updated_at: string;
};

export type Movement = {
  id: string;
  business_id: string;
  ingredient_id: string;
  type: string;
  qty_milli: number;
  unit_cost_paise: number;
  value_paise: number;
  ref_type: string | null;
  ref_id: string | null;
  note: string | null;
  actor_id: string | null;
  created_at: string;
  sync_status: string;
  ingredient_name?: string;
  unit?: string;
};

export type RecipeLine = { id: string; ingredient_id: string; qty_milli: number; name?: string; unit?: string; unit_cost_paise?: number };

export const UNITS = ['g', 'kg', 'ml', 'l', 'packet', 'piece'] as const;

export async function listIngredients(): Promise<Ingredient[]> {
  return all<Ingredient>('SELECT * FROM ingredients ORDER BY name');
}

export async function saveIngredient(input: {
  id?: string;
  name: string;
  unit: string;
  minStockMilli?: number;
  unitCostPaise?: number;
  supplierId?: string | null;
  sku?: string | null;
  openingStockMilli?: number;
  actor?: Pick<AuthUser, 'id'> | null;
}): Promise<string> {
  const business = await requireBusiness();
  const now = nowIso();
  if (input.id) {
    await run('UPDATE ingredients SET name=?, unit=?, min_stock_milli=?, unit_cost_paise=?, supplier_id=?, sku=?, updated_at=? WHERE id=?', [
      input.name,
      input.unit,
      input.minStockMilli ?? 0,
      input.unitCostPaise ?? 0,
      input.supplierId ?? null,
      input.sku ?? null,
      now,
      input.id,
    ]);
    return input.id;
  }
  const id = uuid();
  await transaction(async () => {
    await run(
      `INSERT INTO ingredients (id, business_id, name, sku, unit, stock_milli, min_stock_milli, unit_cost_paise, supplier_id, created_at, updated_at)
       VALUES (?,?,?,?,?,0,?,?,?,?,?)`,
      [id, business.id, input.name, input.sku ?? null, input.unit, input.minStockMilli ?? 0, input.unitCostPaise ?? 0, input.supplierId ?? null, now, now],
    );
    const opening = input.openingStockMilli ?? 0;
    if (opening > 0) {
      await run(
        `INSERT INTO inventory_movements (id, business_id, ingredient_id, type, qty_milli, unit_cost_paise, value_paise, ref_type, ref_id, note, actor_id, created_at, sync_status)
         VALUES (?,?,?,'opening',?,?,?,'opening',?,?,?,?,'pending')`,
        [uuid(), business.id, id, opening, input.unitCostPaise ?? 0, Math.round((opening / 1000) * (input.unitCostPaise ?? 0)), id, 'Opening stock', input.actor?.id ?? null, now],
      );
      await run('UPDATE ingredients SET stock_milli = stock_milli + ? WHERE id = ?', [opening, id]);
    }
  });
  return id;
}

export async function adjustStock(input: {
  ingredientId: string;
  /** Signed change in milli-units. */
  deltaMilli: number;
  type: 'adjustment' | 'wastage' | 'damage' | 'manual' | 'opening';
  note?: string;
  actor?: Pick<AuthUser, 'id'> | null;
}): Promise<void> {
  const business = await requireBusiness();
  const ingredient = await first<Ingredient>('SELECT * FROM ingredients WHERE id = ?', [input.ingredientId]);
  if (!ingredient) throw new Error('Ingredient not found.');
  await transaction(async () => {
    const id = uuid();
    await run(
      `INSERT INTO inventory_movements (id, business_id, ingredient_id, type, qty_milli, unit_cost_paise, value_paise, ref_type, ref_id, note, actor_id, created_at, sync_status)
       VALUES (?,?,?,?,?,?,?,'manual',?,?,?,?,'pending')`,
      [
        id,
        business.id,
        ingredient.id,
        input.type,
        input.deltaMilli,
        ingredient.unit_cost_paise,
        Math.round((input.deltaMilli / 1000) * ingredient.unit_cost_paise),
        id,
        input.note ?? null,
        input.actor?.id ?? null,
        nowIso(),
      ],
    );
    await run('UPDATE ingredients SET stock_milli = stock_milli + ?, updated_at=? WHERE id = ?', [input.deltaMilli, nowIso(), ingredient.id]);
  });
}

export async function getRecipe(menuItemId: string): Promise<{ id: string | null; lines: RecipeLine[] }> {
  const recipe = await first<{ id: string; menu_item_id: string }>('SELECT * FROM recipes WHERE menu_item_id = ?', [menuItemId]);
  if (!recipe) return { id: null, lines: [] };
  const lines = await all<RecipeLine>(
    `SELECT ri.id, ri.ingredient_id, ri.qty_milli, i.name, i.unit, i.unit_cost_paise
     FROM recipe_items ri JOIN ingredients i ON i.id = ri.ingredient_id
     WHERE ri.recipe_id = ? ORDER BY i.name`,
    [recipe.id],
  );
  return { id: recipe.id, lines };
}

export async function saveRecipe(menuItemId: string, lines: { ingredientId: string; qtyMilli: number }[]): Promise<void> {
  const business = await requireBusiness();
  await transaction(async () => {
    let recipe = await first<{ id: string }>('SELECT id FROM recipes WHERE menu_item_id = ?', [menuItemId]);
    if (!recipe) {
      const id = uuid();
      await run('INSERT INTO recipes (id, business_id, menu_item_id, active, created_at) VALUES (?,?,?,1,?)', [id, business.id, menuItemId, nowIso()]);
      recipe = { id };
    }
    await run('DELETE FROM recipe_items WHERE recipe_id = ?', [recipe.id]);
    for (const line of lines) {
      if (line.qtyMilli <= 0) continue;
      await run('INSERT INTO recipe_items (id, recipe_id, ingredient_id, qty_milli) VALUES (?,?,?,?)', [uuid(), recipe.id, line.ingredientId, line.qtyMilli]);
    }
  });
}

export async function listMovements(options?: { ingredientId?: string; limit?: number; type?: string }): Promise<Movement[]> {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (options?.ingredientId) {
    where.push('m.ingredient_id = ?');
    params.push(options.ingredientId);
  }
  if (options?.type) {
    where.push('m.type = ?');
    params.push(options.type);
  }
  params.push(options?.limit ?? 100);
  return all<Movement>(
    `SELECT m.*, i.name AS ingredient_name, i.unit AS unit FROM inventory_movements m
     JOIN ingredients i ON i.id = m.ingredient_id
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY m.created_at DESC LIMIT ?`,
    params,
  );
}

export async function lowStockIngredients(): Promise<Ingredient[]> {
  return all<Ingredient>('SELECT * FROM ingredients WHERE min_stock_milli > 0 AND stock_milli <= min_stock_milli ORDER BY (min_stock_milli - stock_milli) DESC');
}

export async function stockValuation(): Promise<number> {
  const row = await first<{ value: number | null }>('SELECT SUM((stock_milli / 1000.0) * unit_cost_paise) AS value FROM ingredients');
  return Math.round(row?.value ?? 0);
}

export type Supplier = {
  id: string;
  business_id: string;
  name: string;
  phone: string | null;
  address: string | null;
  notes: string | null;
  active: number;
  created_at: string;
  updated_at: string;
};

export async function listSuppliers(): Promise<Supplier[]> {
  return all<Supplier>('SELECT * FROM suppliers WHERE active = 1 ORDER BY name');
}

export async function saveSupplier(input: { id?: string; name: string; phone?: string | null; address?: string | null; notes?: string | null }): Promise<string> {
  const business = await requireBusiness();
  const now = nowIso();
  if (input.id) {
    await run('UPDATE suppliers SET name=?, phone=?, address=?, notes=?, updated_at=? WHERE id=?', [
      input.name,
      input.phone ?? null,
      input.address ?? null,
      input.notes ?? null,
      now,
      input.id,
    ]);
    return input.id;
  }
  const id = uuid();
  await run('INSERT INTO suppliers (id, business_id, name, phone, address, notes, active, created_at, updated_at) VALUES (?,?,?,?,?,?,1,?,?)', [
    id,
    business.id,
    input.name,
    input.phone ?? null,
    input.address ?? null,
    input.notes ?? null,
    now,
    now,
  ]);
  return id;
}

export type Purchase = {
  id: string;
  business_id: string;
  supplier_id: string | null;
  supplier_name: string | null;
  invoice_no: string | null;
  purchase_date: string;
  total_paise: number;
  paid_paise: number;
  payment_method: string | null;
  status: string;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  sync_status: string;
};

export type PurchaseLineInput = {
  ingredientId: string;
  qtyMilli: number;
  unitCostPaise: number;
};

/**
 * Records a purchase, its line items and stock movements atomically.
 * Purchase cost is NOT an expense; it becomes cost of goods only when consumed.
 */
export async function createPurchase(input: {
  supplierId: string | null;
  supplierName: string | null;
  invoiceNo?: string | null;
  purchaseDate: string;
  lines: PurchaseLineInput[];
  paidPaise?: number;
  paymentMethod?: string;
  notes?: string | null;
  actor: AuthUser;
}): Promise<string> {
  const business = await requireBusiness();
  const lines = input.lines.filter((line) => line.qtyMilli > 0 && line.unitCostPaise >= 0);
  if (!lines.length) throw new Error('Add at least one purchase line.');
  const id = uuid();
  const now = nowIso();
  const total = lines.reduce((sum, line) => sum + Math.round((line.qtyMilli / 1000) * line.unitCostPaise), 0);
  const paid = input.paidPaise ?? total;

  await transaction(async () => {
    await run(
      `INSERT INTO purchases (id, business_id, supplier_id, supplier_name, invoice_no, purchase_date, total_paise, paid_paise, payment_method, status, notes, created_by, created_at, updated_at, sync_status)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pending')`,
      [
        id,
        business.id,
        input.supplierId,
        input.supplierName,
        input.invoiceNo ?? null,
        input.purchaseDate,
        total,
        paid,
        input.paymentMethod ?? 'cash',
        paid >= total ? 'paid' : paid > 0 ? 'partial' : 'unpaid',
        input.notes ?? null,
        input.actor.id,
        now,
        now,
      ],
    );

    for (const line of lines) {
      const ingredient = await first<Ingredient>('SELECT * FROM ingredients WHERE id = ?', [line.ingredientId]);
      if (!ingredient) throw new Error('Ingredient missing for purchase line.');
      const lineTotal = Math.round((line.qtyMilli / 1000) * line.unitCostPaise);
      await run('INSERT INTO purchase_items (id, purchase_id, ingredient_id, ingredient_name, qty_milli, unit, unit_cost_paise, total_paise) VALUES (?,?,?,?,?,?,?,?)', [
        uuid(),
        id,
        ingredient.id,
        ingredient.name,
        line.qtyMilli,
        ingredient.unit,
        line.unitCostPaise,
        lineTotal,
      ]);
      await run(
        `INSERT INTO inventory_movements (id, business_id, ingredient_id, type, qty_milli, unit_cost_paise, value_paise, ref_type, ref_id, note, actor_id, created_at, sync_status)
         VALUES (?,?,?,'purchase',?,?,?,'purchase',?,?,?,?,'pending')`,
        [uuid(), business.id, ingredient.id, line.qtyMilli, line.unitCostPaise, lineTotal, id, `Purchase ${input.invoiceNo ?? id.slice(0, 6)}`, input.actor.id, now],
      );
      // Moving average cost, kept in integer paise.
      const newStock = ingredient.stock_milli + line.qtyMilli;
      const oldValue = (ingredient.stock_milli / 1000) * ingredient.unit_cost_paise;
      const newValue = oldValue + lineTotal;
      const newCost = newStock > 0 ? Math.round(newValue / (newStock / 1000)) : line.unitCostPaise;
      await run('UPDATE ingredients SET stock_milli=?, unit_cost_paise=?, updated_at=? WHERE id=?', [newStock, newCost, now, ingredient.id]);
    }
  });

  await run(
    `INSERT INTO audit_logs (id, business_id, actor_id, actor_name, action, entity_type, entity_id, details_json, created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
    [uuid(), business.id, input.actor.id, input.actor.name, 'purchase.create', 'purchase', id, JSON.stringify({ total }), now],
  );

  return id;
}

export async function listPurchases(limit = 50): Promise<Purchase[]> {
  return all<Purchase>('SELECT * FROM purchases ORDER BY purchase_date DESC, created_at DESC LIMIT ?', [limit]);
}

export async function purchaseLines(purchaseId: string) {
  return all<{ id: string; ingredient_name: string; qty_milli: number; unit: string; unit_cost_paise: number; total_paise: number }>(
    'SELECT * FROM purchase_items WHERE purchase_id = ?',
    [purchaseId],
  );
}

/** Ingredient usage for completed orders in a date range, from the movement ledger. */
export async function ingredientConsumption(from: string, to: string) {
  return all<{ ingredient_id: string; name: string; unit: string; qty_milli: number; value_paise: number }>(
    `SELECT m.ingredient_id, i.name, i.unit, SUM(-m.qty_milli) AS qty_milli, SUM(-m.value_paise) AS value_paise
     FROM inventory_movements m JOIN ingredients i ON i.id = m.ingredient_id
     WHERE m.type = 'sale' AND m.created_at >= ? AND m.created_at < ?
     GROUP BY m.ingredient_id ORDER BY value_paise DESC`,
    [`${from}T00:00:00.000Z`, `${to}T23:59:59.999Z`],
  );
}
