import { all, first, nowIso, run } from '@/db/client';
import { uuid } from '@/lib/ids';
import { enqueue } from '@/sync/queue';
import type { AuthUser } from './auth';
import { requireBusiness } from './settings';

export type ExpenseCategory = { id: string; name: string; sort_order: number; active: number };

export type Expense = {
  id: string;
  business_id: string;
  category_id: string | null;
  category_name: string | null;
  title: string;
  amount_paise: number;
  expense_date: string;
  description: string | null;
  payment_method: string;
  receipt_uri: string | null;
  status: string;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string;
  sync_status: string;
};

export const DEFAULT_EXPENSE_CATEGORIES = [
  'Rent',
  'Electricity',
  'Transportation',
  'Repairs',
  'Packaging',
  'Cleaning',
  'Marketing',
  'Miscellaneous',
];

export async function ensureExpenseCategories(): Promise<void> {
  const business = await requireBusiness();
  const existing = await first<{ n: number }>('SELECT COUNT(*) AS n FROM expense_categories WHERE business_id = ?', [business.id]);
  if ((existing?.n ?? 0) > 0) return;
  for (let i = 0; i < DEFAULT_EXPENSE_CATEGORIES.length; i += 1) {
    await run('INSERT INTO expense_categories (id, business_id, name, sort_order, active) VALUES (?,?,?,?,1)', [
      uuid(),
      business.id,
      DEFAULT_EXPENSE_CATEGORIES[i],
      i + 1,
    ]);
  }
}

export async function listExpenseCategories(): Promise<ExpenseCategory[]> {
  return all<ExpenseCategory>('SELECT * FROM expense_categories WHERE active = 1 ORDER BY sort_order, name');
}

export async function addExpenseCategory(name: string): Promise<void> {
  const business = await requireBusiness();
  await run('INSERT INTO expense_categories (id, business_id, name, sort_order, active) VALUES (?,?,?,(SELECT COALESCE(MAX(sort_order),0)+1 FROM expense_categories),1)', [
    uuid(),
    business.id,
    name,
  ]);
}

export async function listExpenses(options?: { from?: string; to?: string; limit?: number }): Promise<Expense[]> {
  const clauses: string[] = [];
  const params: (string | number)[] = [];
  if (options?.from) {
    clauses.push('expense_date >= ?');
    params.push(options.from);
  }
  if (options?.to) {
    clauses.push('expense_date <= ?');
    params.push(options.to);
  }
  params.push(options?.limit ?? 200);
  return all<Expense>(
    `SELECT * FROM expenses ${clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''} ORDER BY expense_date DESC, created_at DESC LIMIT ?`,
    params,
  );
}

export async function createExpense(input: {
  title: string;
  amountPaise: number;
  expenseDate: string;
  categoryId: string | null;
  description?: string | null;
  paymentMethod?: string;
  receiptUri?: string | null;
  actor: AuthUser;
}): Promise<string> {
  if (input.amountPaise <= 0) throw new Error('Amount must be greater than zero.');
  const business = await requireBusiness();
  const category = input.categoryId
    ? await first<{ name: string }>('SELECT name FROM expense_categories WHERE id = ?', [input.categoryId])
    : null;
  const id = uuid();
  await run(
    `INSERT INTO expenses (id, business_id, category_id, category_name, title, amount_paise, expense_date, description, payment_method, receipt_uri, status, created_by, created_by_name, created_at, sync_status)
     VALUES (?,?,?,?,?,?,?,?,?,?, 'approved', ?,?,?, 'pending')`,
    [
      id,
      business.id,
      input.categoryId,
      category?.name ?? null,
      input.title,
      input.amountPaise,
      input.expenseDate,
      input.description ?? null,
      input.paymentMethod ?? 'cash',
      input.receiptUri ?? null,
      input.actor.id,
      input.actor.name,
      nowIso(),
    ],
  );
  const row = await first<Expense>('SELECT * FROM expenses WHERE id = ?', [id]);
  await enqueue('expense', id, 'upsert', row);
  return id;
}

export async function expenseSummary(from: string, to: string): Promise<{ totalPaise: number; byCategory: { name: string; total: number }[] }> {
  const total = await first<{ total: number | null }>(
    'SELECT COALESCE(SUM(amount_paise),0) AS total FROM expenses WHERE expense_date BETWEEN ? AND ? AND status <> ?',
    [from, to, 'rejected'],
  );
  const byCategory = await all<{ name: string; total: number }>(
    `SELECT COALESCE(category_name,'Uncategorised') AS name, SUM(amount_paise) AS total
     FROM expenses WHERE expense_date BETWEEN ? AND ? AND status <> 'rejected'
     GROUP BY name ORDER BY total DESC`,
    [from, to],
  );
  return { totalPaise: total?.total ?? 0, byCategory };
}
