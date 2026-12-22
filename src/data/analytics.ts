import { all, first } from '@/db/client';
import { addDays, istDate, weekdayName } from '@/lib/dates';

/**
 * All dashboard numbers are computed from stored orders, payments, expenses,
 * purchases and stock movements. Nothing here is hardcoded.
 */

export type RangeSummary = {
  revenuePaise: number;
  orderCount: number;
  averageOrderPaise: number;
  cashPaise: number;
  upiPaise: number;
  cardPaise: number;
  discountsPaise: number;
  refundsPaise: number;
  pendingPaise: number;
  taxPaise: number;
  expensesPaise: number;
  purchasesPaise: number;
  salaryPaise: number;
  ingredientCostPaise: number;
  grossProfitPaise: number;
  netProfitPaise: number;
};

const dayStart = (date: string) => `${date}T00:00:00.000Z`;
const dayEnd = (date: string) => `${addDays(date, 1)}T00:00:00.000Z`;

export async function rangeSummary(from: string, to: string): Promise<RangeSummary> {
  const range = [`${from}T00:00:00.000Z`, `${addDays(to, 1)}T00:00:00.000Z`];

  const sales = await first<{
    revenue: number | null;
    orders: number | null;
    discounts: number | null;
    refunds: number | null;
    tax: number | null;
    pending: number | null;
  }>(
    `SELECT
       COALESCE(SUM(CASE WHEN status='completed' THEN total_paise ELSE 0 END),0) AS revenue,
       COALESCE(SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END),0) AS orders,
       COALESCE(SUM(CASE WHEN status='completed' THEN discount_paise ELSE 0 END),0) AS discounts,
       COALESCE(SUM(CASE WHEN status='completed' THEN refunded_paise ELSE 0 END),0) AS refunds,
       COALESCE(SUM(CASE WHEN status='completed' THEN tax_paise ELSE 0 END),0) AS tax,
       COALESCE(SUM(CASE WHEN status IN ('open','preparing','ready') THEN MAX(total_paise - paid_paise, 0) ELSE 0 END),0) AS pending
     FROM orders WHERE business_date BETWEEN ? AND ?`,
    [from, to],
  );

  const methods = await all<{ method: string; total: number }>(
    `SELECT p.method, COALESCE(SUM(p.amount_paise),0) AS total FROM payments p
     JOIN orders o ON o.id = p.order_id
     WHERE o.business_date BETWEEN ? AND ? AND p.status = 'captured' AND p.method <> 'refund'
     GROUP BY p.method`,
    [from, to],
  );
  const methodTotal = (name: string) => methods.find((row) => row.method === name)?.total ?? 0;

  const expenses = await first<{ total: number | null }>(
    `SELECT COALESCE(SUM(amount_paise),0) AS total FROM expenses WHERE expense_date BETWEEN ? AND ? AND status <> 'rejected'`,
    [from, to],
  );
  const purchases = await first<{ total: number | null }>(
    `SELECT COALESCE(SUM(total_paise),0) AS total FROM purchases WHERE purchase_date BETWEEN ? AND ?`,
    [from, to],
  );
  const salaries = await first<{ total: number | null }>(
    `SELECT COALESCE(SUM(net_paise),0) AS total FROM salary_records WHERE type='salary' AND created_at >= ? AND created_at < ?`,
    range,
  );
  const ingredientCost = await first<{ total: number | null }>(
    `SELECT COALESCE(SUM(-value_paise),0) AS total FROM inventory_movements
     WHERE type='sale' AND created_at >= ? AND created_at < ?`,
    range,
  );

  const revenue = (sales?.revenue ?? 0) - (sales?.refunds ?? 0);
  const grossProfit = revenue - (sales?.tax ?? 0) - (ingredientCost?.total ?? 0);
  const netProfit = grossProfit - (expenses?.total ?? 0) - (salaries?.total ?? 0);
  const orderCount = sales?.orders ?? 0;

  return {
    revenuePaise: revenue,
    orderCount,
    averageOrderPaise: orderCount > 0 ? Math.round(revenue / orderCount) : 0,
    cashPaise: methodTotal('cash'),
    upiPaise: methodTotal('upi'),
    cardPaise: methodTotal('card'),
    discountsPaise: sales?.discounts ?? 0,
    refundsPaise: sales?.refunds ?? 0,
    pendingPaise: sales?.pending ?? 0,
    taxPaise: sales?.tax ?? 0,
    expensesPaise: expenses?.total ?? 0,
    purchasesPaise: purchases?.total ?? 0,
    salaryPaise: salaries?.total ?? 0,
    ingredientCostPaise: ingredientCost?.total ?? 0,
    grossProfitPaise: grossProfit,
    netProfitPaise: netProfit,
  };
}

export async function dailySalesSeries(from: string, to: string): Promise<{ date: string; revenuePaise: number; orders: number }[]> {
  const rows = await all<{ business_date: string; revenue: number; orders: number }>(
    `SELECT business_date, COALESCE(SUM(total_paise - refunded_paise),0) AS revenue, COUNT(*) AS orders
     FROM orders WHERE status='completed' AND business_date BETWEEN ? AND ?
     GROUP BY business_date ORDER BY business_date`,
    [from, to],
  );
  const map = new Map(rows.map((row) => [row.business_date, row]));
  const series: { date: string; revenuePaise: number; orders: number }[] = [];
  let cursor = from;
  while (cursor <= to) {
    const row = map.get(cursor);
    series.push({ date: cursor, revenuePaise: row?.revenue ?? 0, orders: row?.orders ?? 0 });
    cursor = addDays(cursor, 1);
  }
  return series;
}

export async function hourlySales(date: string): Promise<{ hour: number; revenuePaise: number; orders: number }[]> {
  const rows = await all<{ hour: string; revenue: number; orders: number }>(
    `SELECT substr(created_at, 12, 2) AS hour, COALESCE(SUM(total_paise - refunded_paise),0) AS revenue, COUNT(*) AS orders
     FROM orders WHERE status='completed' AND business_date = ?
     GROUP BY hour ORDER BY hour`,
    [date],
  );
  const map = new Map(rows.map((row) => [Number(row.hour), row]));
  return Array.from({ length: 24 }, (_, hour) => ({
    hour,
    revenuePaise: map.get(hour)?.revenue ?? 0,
    orders: map.get(hour)?.orders ?? 0,
  }));
}

export async function bestSellers(from: string, to: string, limit = 5) {
  return all<{ menu_item_id: string; name: string; qty: number; revenue: number }>(
    `SELECT oi.menu_item_id, oi.name, SUM(oi.qty) AS qty, SUM(oi.line_total_paise) AS revenue
     FROM order_items oi JOIN orders o ON o.id = oi.order_id
     WHERE o.status='completed' AND o.business_date BETWEEN ? AND ? AND oi.removed_at IS NULL
     GROUP BY oi.menu_item_id ORDER BY qty DESC LIMIT ?`,
    [from, to, limit],
  );
}

export async function slowSellers(from: string, to: string, limit = 5) {
  return all<{ menu_item_id: string; name: string; qty: number; revenue: number }>(
    `SELECT m.id AS menu_item_id, m.name, COALESCE(SUM(oi.qty),0) AS qty, COALESCE(SUM(oi.line_total_paise),0) AS revenue
     FROM menu_items m
     LEFT JOIN order_items oi ON oi.menu_item_id = m.id
     LEFT JOIN orders o ON o.id = oi.order_id AND o.status='completed' AND o.business_date BETWEEN ? AND ?
     WHERE m.is_active = 1
     GROUP BY m.id ORDER BY qty ASC, m.name LIMIT ?`,
    [from, to, limit],
  );
}

export async function openOrderStats() {
  const row = await first<{ active: number; preparing: number; ready: number; pending: number | null }>(
    `SELECT
       COALESCE(SUM(CASE WHEN status='open' THEN 1 ELSE 0 END),0) AS active,
       COALESCE(SUM(CASE WHEN status='preparing' THEN 1 ELSE 0 END),0) AS preparing,
       COALESCE(SUM(CASE WHEN status='ready' THEN 1 ELSE 0 END),0) AS ready,
       COALESCE(SUM(CASE WHEN status IN ('open','preparing','ready') THEN MAX(total_paise - paid_paise, 0) ELSE 0 END),0) AS pending
     FROM orders`,
  );
  return {
    active: row?.active ?? 0,
    preparing: row?.preparing ?? 0,
    ready: row?.ready ?? 0,
    pendingPaise: row?.pending ?? 0,
  };
}

/** Weekday-specific average revenue for the same weekday in the last 8 weeks. */
export async function forecastNextDay(targetDate = addDays(istDate(), 1)) {
  const weekday = weekdayName(targetDate);
  const from = addDays(istDate(), -56);
  const rows = await all<{ business_date: string; revenue: number; orders: number }>(
    `SELECT business_date, SUM(total_paise - refunded_paise) AS revenue, COUNT(*) AS orders
     FROM orders WHERE status='completed' AND business_date BETWEEN ? AND ?
     GROUP BY business_date ORDER BY business_date`,
    [from, istDate()],
  );
  const sameWeekday = rows.filter((row) => weekdayName(row.business_date) === weekday);
  const recentDays = rows.slice(-14);
  if (rows.length < 5 || sameWeekday.length < 2) {
    return {
      available: false,
      reason: `Need at least 2 past ${weekday}s of sales. Not enough history yet.`,
      targetDate,
      weekday,
      expectedRevenuePaise: 0,
      expectedOrders: 0,
      confidence: 'low' as const,
      basis: `Based on ${rows.length} sales days`,
    };
  }
  const weekdayAvg = Math.round(sameWeekday.reduce((sum, row) => sum + row.revenue, 0) / sameWeekday.length);
  const recentAvg = recentDays.length ? Math.round(recentDays.reduce((sum, row) => sum + row.revenue, 0) / recentDays.length) : weekdayAvg;
  const expectedRevenue = Math.round(weekdayAvg * 0.7 + recentAvg * 0.3);
  const weekdayOrders = Math.round(sameWeekday.reduce((sum, row) => sum + row.orders, 0) / sameWeekday.length);
  const confidence = sameWeekday.length >= 4 ? 'medium' : 'low';
  return {
    available: true,
    reason: null,
    targetDate,
    weekday,
    expectedRevenuePaise: expectedRevenue,
    expectedOrders: weekdayOrders,
    confidence: confidence as 'low' | 'medium' | 'high',
    basis: `${sameWeekday.length} past ${weekday}s + last ${recentDays.length} sales days`,
  };
}

export async function productForecast(from: string, to: string, limit = 5) {
  const days = await first<{ n: number }>(
    `SELECT COUNT(DISTINCT business_date) AS n FROM orders WHERE status='completed' AND business_date BETWEEN ? AND ?`,
    [from, to],
  );
  const rows = await all<{ name: string; qty: number; revenue: number }>(
    `SELECT oi.name, SUM(oi.qty) AS qty, SUM(oi.line_total_paise) AS revenue
     FROM order_items oi JOIN orders o ON o.id = oi.order_id
     WHERE o.status='completed' AND o.business_date BETWEEN ? AND ? AND oi.removed_at IS NULL
     GROUP BY oi.menu_item_id ORDER BY qty DESC LIMIT ?`,
    [from, to, limit],
  );
  const businessDays = Math.max(1, days?.n ?? 0);
  return rows.map((row) => ({
    name: row.name,
    avgPerDay: Math.round((row.qty / businessDays) * 10) / 10,
    revenuePaise: row.revenue,
  }));
}

export async function productPerformance(from: string, to: string) {
  return all<{ menu_item_id: string; name: string; qty: number; revenue: number; orders: number }>(
    `SELECT oi.menu_item_id, oi.name, SUM(oi.qty) AS qty, SUM(oi.line_total_paise) AS revenue, COUNT(DISTINCT oi.order_id) AS orders
     FROM order_items oi JOIN orders o ON o.id = oi.order_id
     WHERE o.status='completed' AND o.business_date BETWEEN ? AND ? AND oi.removed_at IS NULL
     GROUP BY oi.menu_item_id ORDER BY revenue DESC`,
    [from, to],
  );
}

export async function weekdayPerformance(from: string, to: string) {
  const rows = await dailySalesSeries(from, to);
  const buckets = new Map<string, { revenuePaise: number; days: number }>();
  for (const row of rows) {
    if (row.revenuePaise === 0) continue;
    const name = weekdayName(row.date);
    const bucket = buckets.get(name) ?? { revenuePaise: 0, days: 0 };
    bucket.revenuePaise += row.revenuePaise;
    bucket.days += 1;
    buckets.set(name, bucket);
  }
  return Array.from(buckets.entries()).map(([weekday, bucket]) => ({
    weekday,
    averagePaise: Math.round(bucket.revenuePaise / bucket.days),
    days: bucket.days,
  }));
}

export async function wastageSummary(from: string, to: string) {
  return all<{ name: string; unit: string; qty_milli: number; value_paise: number }>(
    `SELECT i.name, i.unit, SUM(-m.qty_milli) AS qty_milli, SUM(-m.value_paise) AS value_paise
     FROM inventory_movements m JOIN ingredients i ON i.id = m.ingredient_id
     WHERE m.type IN ('wastage','damage') AND m.created_at >= ? AND m.created_at < ?
     GROUP BY m.ingredient_id ORDER BY value_paise DESC`,
    [`${from}T00:00:00.000Z`, dayEnd(to)],
  );
}

export async function ingredientsForDate(date: string) {
  return all<{ name: string; unit: string; qty_milli: number; min_stock_milli: number }>(
    `SELECT i.name, i.unit, i.stock_milli AS qty_milli, i.min_stock_milli FROM ingredients i ORDER BY i.name`,
  );
}

export function resolveRange(preset: string, custom?: { from: string; to: string }): { from: string; to: string; label: string } {
  const today = istDate();
  switch (preset) {
    case 'yesterday': {
      const date = addDays(today, -1);
      return { from: date, to: date, label: 'Yesterday' };
    }
    case '7d':
      return { from: addDays(today, -6), to: today, label: 'Last 7 days' };
    case '30d':
      return { from: addDays(today, -29), to: today, label: 'Last 30 days' };
    case 'month':
      return { from: `${today.slice(0, 7)}-01`, to: today, label: 'This month' };
    case 'custom':
      return { from: custom?.from ?? today, to: custom?.to ?? today, label: 'Custom range' };
    default:
      return { from: today, to: today, label: 'Today' };
  }
}

export const dayRange = { dayStart, dayEnd };
