import { all, first, nowIso, run } from '@/db/client';
import { uuid } from '@/lib/ids';
import { requireBusiness } from './settings';

export type Customer = {
  id: string;
  business_id: string;
  name: string;
  phone: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export async function listCustomers(search?: string): Promise<(Customer & { orders: number; spent_paise: number })[]> {
  const params: string[] = [];
  let where = '';
  if (search) {
    where = 'WHERE c.name LIKE ? OR c.phone LIKE ?';
    params.push(`%${search}%`, `%${search}%`);
  }
  return all(
    `SELECT c.*, COUNT(o.id) AS orders, COALESCE(SUM(o.total_paise - o.refunded_paise),0) AS spent_paise
     FROM customers c LEFT JOIN orders o ON o.customer_id = c.id AND o.status='completed'
     ${where} GROUP BY c.id ORDER BY c.name LIMIT 200`,
    params,
  );
}

export async function getCustomer(id: string): Promise<Customer | null> {
  return first<Customer>('SELECT * FROM customers WHERE id = ?', [id]);
}

export async function saveCustomer(input: { id?: string; name: string; phone?: string | null; notes?: string | null }): Promise<string> {
  const business = await requireBusiness();
  const now = nowIso();
  if (input.id) {
    await run('UPDATE customers SET name=?, phone=?, notes=?, updated_at=? WHERE id=?', [input.name, input.phone ?? null, input.notes ?? null, now, input.id]);
    return input.id;
  }
  const id = uuid();
  await run('INSERT INTO customers (id, business_id, name, phone, notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?)', [
    id,
    business.id,
    input.name,
    input.phone ?? null,
    input.notes ?? null,
    now,
    now,
  ]);
  return id;
}

export async function customerOrders(customerId: string) {
  return all<{ id: string; token_no: number; business_date: string; total_paise: number; status: string }>(
    'SELECT id, token_no, business_date, total_paise, status FROM orders WHERE customer_id = ? ORDER BY created_at DESC LIMIT 50',
    [customerId],
  );
}
