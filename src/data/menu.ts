import { all, first, nowIso, run } from '@/db/client';
import { uuid } from '@/lib/ids';
import { requireBusiness } from './settings';

export type Category = {
  id: string;
  business_id: string;
  name: string;
  color: string | null;
  sort_order: number;
  active: number;
  updated_at: string;
};

export type MenuItem = {
  id: string;
  business_id: string;
  category_id: string | null;
  name: string;
  sku: string | null;
  description: string | null;
  price_paise: number;
  compare_at_price_paise?: number | null;
  cost_paise: number;
  gst_rate: number;
  image_uri: string | null;
  is_active: number;
  is_favourite: number;
  sort_order: number;
  prep_minutes: number;
  batch_capacity: number;
  created_at: string;
  updated_at: string;
  category_name?: string | null;
  has_recipe?: number;
  available_servings?: number | null;
};

export type Variant = {
  id: string;
  menu_item_id: string;
  name: string;
  price_delta_paise: number;
  is_default: number;
  active: number;
};

export type AddOn = { id: string; name: string; price_paise: number; active: number };

export async function listCategories(includeInactive = false): Promise<Category[]> {
  return all(
    `SELECT * FROM categories ${includeInactive ? '' : 'WHERE active = 1'} ORDER BY sort_order, name`,
  );
}

export async function saveCategory(input: { id?: string; name: string; color?: string | null; sortOrder?: number }): Promise<string> {
  const business = await requireBusiness();
  const now = nowIso();
  if (input.id) {
    await run('UPDATE categories SET name=?, color=?, sort_order=?, updated_at=? WHERE id=?', [
      input.name,
      input.color ?? null,
      input.sortOrder ?? 0,
      now,
      input.id,
    ]);
    return input.id;
  }
  const id = uuid();
  const row = await first<{ n: number }>('SELECT COALESCE(MAX(sort_order),0)+1 AS n FROM categories WHERE business_id = ?', [business.id]);
  await run('INSERT INTO categories (id, business_id, name, color, sort_order, active, updated_at) VALUES (?,?,?,?,?,1,?)', [
    id,
    business.id,
    input.name,
    input.color ?? null,
    input.sortOrder ?? row?.n ?? 1,
    now,
  ]);
  return id;
}

export async function setCategoryActive(id: string, active: boolean): Promise<void> {
  await run('UPDATE categories SET active=?, updated_at=? WHERE id=?', [active ? 1 : 0, nowIso(), id]);
}

export async function listMenuItems(options?: { categoryId?: string; search?: string; activeOnly?: boolean }): Promise<MenuItem[]> {
  const clauses: string[] = [];
  const params: (string | number)[] = [];
  if (options?.categoryId) {
    clauses.push('m.category_id = ?');
    params.push(options.categoryId);
  }
  if (options?.search) {
    clauses.push('(m.name LIKE ? OR m.sku LIKE ?)');
    params.push(`%${options.search}%`, `%${options.search}%`);
  }
  if (options?.activeOnly) clauses.push('m.is_active = 1');
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return all<MenuItem>(
    `SELECT m.*, c.name AS category_name,
       (SELECT COUNT(*) FROM recipes r WHERE r.menu_item_id = m.id AND r.active = 1) AS has_recipe,
       (
         SELECT CAST(MIN(i.stock_milli / ri.qty_milli) AS INTEGER)
         FROM recipes r
         JOIN recipe_items ri ON ri.recipe_id = r.id
         JOIN ingredients i ON i.id = ri.ingredient_id
         WHERE r.menu_item_id = m.id AND ri.qty_milli > 0
       ) AS available_servings
     FROM menu_items m
     LEFT JOIN categories c ON c.id = m.category_id
     ${where}
     ORDER BY m.sort_order, m.name`,
    params,
  );
}

export async function getMenuItem(id: string): Promise<MenuItem | null> {
  return first<MenuItem>('SELECT * FROM menu_items WHERE id = ?', [id]);
}

export async function saveMenuItem(input: {
  id?: string;
  name: string;
  categoryId: string | null;
  pricePaise: number;
  compareAtPricePaise?: number | null;
  costPaise: number;
  gstRate: number;
  sku?: string | null;
  description?: string | null;
  imageUri?: string | null;
  isActive?: boolean;
  isFavourite?: boolean;
  prepMinutes?: number;
  batchCapacity?: number;
}): Promise<string> {
  const business = await requireBusiness();
  const now = nowIso();
  if (input.id) {
    await run(
      `UPDATE menu_items SET name=?, category_id=?, price_paise=?, compare_at_price_paise=?, cost_paise=?, gst_rate=?, sku=?, description=?, image_uri=?, is_active=?, is_favourite=?, prep_minutes=?, batch_capacity=?, updated_at=? WHERE id=?`,
      [
        input.name,
        input.categoryId,
        input.pricePaise,
        input.compareAtPricePaise ?? null,
        input.costPaise,
        input.gstRate,
        input.sku ?? null,
        input.description ?? null,
        input.imageUri ?? null,
        input.isActive === false ? 0 : 1,
        input.isFavourite ? 1 : 0,
        Math.max(1, input.prepMinutes ?? 8),
        Math.max(1, input.batchCapacity ?? 4),
        now,
        input.id,
      ],
    );
    return input.id;
  }
  const id = uuid();
  const order = await first<{ n: number }>('SELECT COALESCE(MAX(sort_order),0)+1 AS n FROM menu_items WHERE business_id = ?', [business.id]);
  await run(
    `INSERT INTO menu_items (id, business_id, category_id, name, sku, description, price_paise, compare_at_price_paise, cost_paise, gst_rate, image_uri, is_active, is_favourite, sort_order, prep_minutes, batch_capacity, created_at, updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      id,
      business.id,
      input.categoryId,
      input.name,
      input.sku ?? null,
      input.description ?? null,
      input.pricePaise,
      input.compareAtPricePaise ?? null,
      input.costPaise,
      input.gstRate,
      input.imageUri ?? null,
      input.isActive === false ? 0 : 1,
      input.isFavourite ? 1 : 0,
      order?.n ?? 1,
      Math.max(1, input.prepMinutes ?? 8),
      Math.max(1, input.batchCapacity ?? 4),
      now,
      now,
    ],
  );
  return id;
}

export async function updatePrice(id: string, pricePaise: number): Promise<void> {
  await run('UPDATE menu_items SET price_paise=?, updated_at=? WHERE id=?', [pricePaise, nowIso(), id]);
}

export async function toggleActive(id: string, active: boolean): Promise<void> {
  await run('UPDATE menu_items SET is_active=?, updated_at=? WHERE id=?', [active ? 1 : 0, nowIso(), id]);
}

export async function toggleFavourite(id: string, favourite: boolean): Promise<void> {
  await run('UPDATE menu_items SET is_favourite=? WHERE id=?', [favourite ? 1 : 0, id]);
}

export async function deleteMenuItem(id: string): Promise<void> {
  await run('DELETE FROM item_variants WHERE menu_item_id = ?', [id]);
  await run('UPDATE recipes SET active = 0 WHERE menu_item_id = ?', [id]);
  await run('DELETE FROM menu_items WHERE id = ?', [id]);
}

export async function listVariants(menuItemId: string): Promise<Variant[]> {
  return all('SELECT * FROM item_variants WHERE menu_item_id = ? AND active = 1 ORDER BY name', [menuItemId]);
}

export async function saveVariant(input: { id?: string; menuItemId: string; name: string; priceDeltaPaise: number }): Promise<void> {
  const business = await requireBusiness();
  if (input.id) {
    await run('UPDATE item_variants SET name=?, price_delta_paise=? WHERE id=?', [input.name, input.priceDeltaPaise, input.id]);
    return;
  }
  await run('INSERT INTO item_variants (id, business_id, menu_item_id, name, price_delta_paise, is_default, active) VALUES (?,?,?,?,?,0,1)', [
    uuid(),
    business.id,
    input.menuItemId,
    input.name,
    input.priceDeltaPaise,
  ]);
}

export async function deleteVariant(id: string): Promise<void> {
  await run('UPDATE item_variants SET active=0 WHERE id=?', [id]);
}

export async function listAddOns(): Promise<AddOn[]> {
  return all('SELECT * FROM add_ons WHERE active = 1 ORDER BY name');
}

export async function saveAddOn(input: { id?: string; name: string; pricePaise: number }): Promise<void> {
  const business = await requireBusiness();
  if (input.id) {
    await run('UPDATE add_ons SET name=?, price_paise=? WHERE id=?', [input.name, input.pricePaise, input.id]);
    return;
  }
  await run('INSERT INTO add_ons (id, business_id, name, price_paise, active) VALUES (?,?,?,?,1)', [
    uuid(),
    business.id,
    input.name,
    input.pricePaise,
  ]);
}
