import { all } from '@/db/client';
import { addDays, istDate } from '@/lib/dates';
import { formatPaise } from '@/lib/money';
import { formatToken } from '@/lib/token';

export type ReportTable = { title: string; columns: string[]; rows: (string | number)[][]; summary?: string[] };

export type ReportKey =
  | 'sales'
  | 'products'
  | 'inventory'
  | 'expenses'
  | 'purchases'
  | 'employees'
  | 'salary'
  | 'gst'
  | 'payments'
  | 'profitability';

export const REPORTS: { key: ReportKey; name: string; description: string; financial?: boolean }[] = [
  { key: 'sales', name: 'Sales report', description: 'Orders, revenue and payment status' },
  { key: 'products', name: 'Product report', description: 'Units sold and revenue per item' },
  { key: 'inventory', name: 'Inventory report', description: 'Stock levels and valuation' },
  { key: 'expenses', name: 'Expense report', description: 'Spending by category' },
  { key: 'purchases', name: 'Purchase report', description: 'Supplier purchases and payments' },
  { key: 'employees', name: 'Employee report', description: 'Attendance summary' },
  { key: 'salary', name: 'Salary report', description: 'Salary and advance payments', financial: true },
  { key: 'gst', name: 'GST report', description: 'Taxable value and tax collected', financial: true },
  { key: 'payments', name: 'Payment report', description: 'Cash, UPI and card collections' },
  { key: 'profitability', name: 'Profitability report', description: 'Revenue, cost and profit', financial: true },
];

export async function buildReport(key: ReportKey, from: string, to: string): Promise<ReportTable> {
  switch (key) {
    case 'sales': {
      const rows = await all<{ token_no: number; business_date: string; status: string; total_paise: number; paid_paise: number; payment_status: string; invoice_no: string | null }>(
        `SELECT token_no, business_date, status, total_paise, paid_paise, payment_status, invoice_no FROM orders
         WHERE business_date BETWEEN ? AND ? AND status <> 'cancelled' ORDER BY business_date, token_no`,
        [from, to],
      );
      return {
        title: `Sales ${from} to ${to}`,
        columns: ['Date', 'Token', 'Status', 'Total', 'Paid', 'Payment'],
        rows: rows.map((row) => [row.business_date, formatToken(row.token_no), row.status, formatPaise(row.total_paise), formatPaise(row.paid_paise), row.payment_status]),
        summary: [`Orders: ${rows.length}`, `Total: ${formatPaise(rows.reduce((sum, row) => sum + row.total_paise, 0))}`],
      };
    }
    case 'products': {
      const rows = await all<{ name: string; qty: number; revenue: number }>(
        `SELECT oi.name, SUM(oi.qty) AS qty, SUM(oi.line_total_paise) AS revenue FROM order_items oi
         JOIN orders o ON o.id = oi.order_id WHERE o.status='completed' AND o.business_date BETWEEN ? AND ?
         GROUP BY oi.menu_item_id ORDER BY revenue DESC`,
        [from, to],
      );
      return {
        title: `Products ${from} to ${to}`,
        columns: ['Item', 'Units', 'Revenue'],
        rows: rows.map((row) => [row.name, row.qty, formatPaise(row.revenue)]),
      };
    }
    case 'inventory': {
      const rows = await all<{ name: string; unit: string; stock_milli: number; min_stock_milli: number; unit_cost_paise: number }>(
        'SELECT name, unit, stock_milli, min_stock_milli, unit_cost_paise FROM ingredients ORDER BY name',
      );
      return {
        title: 'Inventory valuation',
        columns: ['Ingredient', 'Stock', 'Unit', 'Min stock', 'Unit cost', 'Value'],
        rows: rows.map((row) => [
          row.name,
          (row.stock_milli / 1000).toFixed(2),
          row.unit,
          (row.min_stock_milli / 1000).toFixed(2),
          formatPaise(row.unit_cost_paise),
          formatPaise(Math.round((row.stock_milli / 1000) * row.unit_cost_paise)),
        ]),
      };
    }
    case 'expenses': {
      const rows = await all<{ expense_date: string; title: string; category_name: string | null; amount_paise: number; payment_method: string }>(
        'SELECT expense_date, title, category_name, amount_paise, payment_method FROM expenses WHERE expense_date BETWEEN ? AND ? ORDER BY expense_date',
        [from, to],
      );
      return {
        title: `Expenses ${from} to ${to}`,
        columns: ['Date', 'Title', 'Category', 'Amount', 'Paid by'],
        rows: rows.map((row) => [row.expense_date, row.title, row.category_name ?? '', formatPaise(row.amount_paise), row.payment_method]),
        summary: [`Total: ${formatPaise(rows.reduce((sum, row) => sum + row.amount_paise, 0))}`],
      };
    }
    case 'purchases': {
      const rows = await all<{ purchase_date: string; supplier_name: string | null; invoice_no: string | null; total_paise: number; paid_paise: number; status: string }>(
        'SELECT purchase_date, supplier_name, invoice_no, total_paise, paid_paise, status FROM purchases WHERE purchase_date BETWEEN ? AND ? ORDER BY purchase_date',
        [from, to],
      );
      return {
        title: `Purchases ${from} to ${to}`,
        columns: ['Date', 'Supplier', 'Invoice', 'Total', 'Paid', 'Status'],
        rows: rows.map((row) => [row.purchase_date, row.supplier_name ?? '', row.invoice_no ?? '', formatPaise(row.total_paise), formatPaise(row.paid_paise), row.status]),
        summary: [`Total: ${formatPaise(rows.reduce((sum, row) => sum + row.total_paise, 0))}`],
      };
    }
    case 'employees': {
      const rows = await all<{ name: string; designation: string | null; present: number; absent: number; leave_days: number }>(
        `SELECT e.name, e.designation,
           COALESCE(SUM(CASE WHEN a.status='present' THEN 1 ELSE 0 END),0) AS present,
           COALESCE(SUM(CASE WHEN a.status='absent' THEN 1 ELSE 0 END),0) AS absent,
           COALESCE(SUM(CASE WHEN a.status='leave' THEN 1 ELSE 0 END),0) AS leave_days
         FROM employees e LEFT JOIN attendance a ON a.employee_id = e.id AND a.date BETWEEN ? AND ?
         WHERE e.active = 1 GROUP BY e.id ORDER BY e.name`,
        [from, to],
      );
      return {
        title: `Attendance ${from} to ${to}`,
        columns: ['Employee', 'Role', 'Present', 'Absent', 'Leave'],
        rows: rows.map((row) => [row.name, row.designation ?? '', row.present, row.absent, row.leave_days]),
      };
    }
    case 'salary': {
      const rows = await all<{ name: string; period: string; type: string; net_paise: number; paid_on: string | null }>(
        `SELECT e.name, s.period, s.type, s.net_paise, s.paid_on FROM salary_records s
         JOIN employees e ON e.id = s.employee_id WHERE s.period BETWEEN ? AND ? ORDER BY s.period, e.name`,
        [from.slice(0, 7), to.slice(0, 7)],
      );
      return {
        title: `Salary ${from.slice(0, 7)} to ${to.slice(0, 7)}`,
        columns: ['Employee', 'Period', 'Type', 'Amount', 'Paid on'],
        rows: rows.map((row) => [row.name, row.period, row.type, formatPaise(row.net_paise), row.paid_on ?? '']),
        summary: [`Total: ${formatPaise(rows.reduce((sum, row) => sum + row.net_paise, 0))}`],
      };
    }
    case 'gst': {
      const rows = await all<{ business_date: string; taxable: number; tax: number; total: number }>(
        `SELECT business_date, SUM(total_paise - tax_paise) AS taxable, SUM(tax_paise) AS tax, SUM(total_paise) AS total
         FROM orders WHERE status='completed' AND business_date BETWEEN ? AND ? GROUP BY business_date ORDER BY business_date`,
        [from, to],
      );
      return {
        title: `GST summary ${from} to ${to}`,
        columns: ['Date', 'Taxable value', 'Tax', 'Invoice total'],
        rows: rows.map((row) => [row.business_date, formatPaise(row.taxable), formatPaise(row.tax), formatPaise(row.total)]),
        summary: [
          `Taxable: ${formatPaise(rows.reduce((sum, row) => sum + row.taxable, 0))}`,
          `Tax collected: ${formatPaise(rows.reduce((sum, row) => sum + row.tax, 0))}`,
        ],
      };
    }
    case 'payments': {
      const rows = await all<{ method: string; total: number; count: number }>(
        `SELECT p.method, SUM(p.amount_paise) AS total, COUNT(*) AS count FROM payments p
         JOIN orders o ON o.id = p.order_id WHERE o.business_date BETWEEN ? AND ? GROUP BY p.method`,
        [from, to],
      );
      return {
        title: `Payments ${from} to ${to}`,
        columns: ['Method', 'Payments', 'Amount'],
        rows: rows.map((row) => [row.method, row.count, formatPaise(row.total)]),
      };
    }
    case 'profitability':
    default: {
      const rows = await all<{ business_date: string; revenue: number; tax: number; orders: number }>(
        `SELECT business_date, SUM(total_paise - refunded_paise) AS revenue, SUM(tax_paise) AS tax, COUNT(*) AS orders
         FROM orders WHERE status='completed' AND business_date BETWEEN ? AND ? GROUP BY business_date ORDER BY business_date`,
        [from, to],
      );
      const cost = await all<{ day: string; cost: number }>(
        `SELECT substr(created_at, 1, 10) AS day, SUM(-value_paise) AS cost FROM inventory_movements
         WHERE type='sale' AND created_at >= ? AND created_at < ? GROUP BY day`,
        [`${from}T00:00:00.000Z`, `${addDays(to, 1)}T00:00:00.000Z`],
      );
      const expense = await all<{ day: string; total: number }>(
        `SELECT expense_date AS day, SUM(amount_paise) AS total FROM expenses WHERE expense_date BETWEEN ? AND ? GROUP BY day`,
        [from, to],
      );
      const costMap = new Map(cost.map((row) => [row.day, row.cost]));
      const expenseMap = new Map(expense.map((row) => [row.day, row.total]));
      return {
        title: `Profitability ${from} to ${to}`,
        columns: ['Date', 'Orders', 'Revenue', 'Tax', 'Ingredient cost', 'Expenses', 'Gross profit', 'Net profit'],
        rows: rows.map((row) => {
          const ingredient = costMap.get(row.business_date) ?? 0;
          const spending = expenseMap.get(row.business_date) ?? 0;
          const gross = row.revenue - row.tax - ingredient;
          return [
            row.business_date,
            row.orders,
            formatPaise(row.revenue),
            formatPaise(row.tax),
            formatPaise(ingredient),
            formatPaise(spending),
            formatPaise(gross),
            formatPaise(gross - spending),
          ];
        }),
      };
    }
  }
}

export function reportToCsv(table: ReportTable): string {
  const escape = (value: string | number) => {
    const text = String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const lines = [table.columns.map(escape).join(',')];
  for (const row of table.rows) lines.push(row.map(escape).join(','));
  if (table.summary?.length) {
    lines.push('');
    for (const line of table.summary) lines.push(escape(line));
  }
  return lines.join('\n');
}

export function reportToHtml(table: ReportTable, businessName: string): string {
  const rows = table.rows
    .map((row) => `<tr>${row.map((cell) => `<td>${String(cell)}</td>`).join('')}</tr>`)
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8" />
  <style>
    body{font-family:-apple-system,Roboto,Arial,sans-serif;color:#202321;padding:24px;}
    h1{font-size:18px;margin:0 0 4px}
    .brand{color:#B97920;font-weight:700;letter-spacing:1px;font-size:12px}
    table{border-collapse:collapse;width:100%;margin-top:16px;font-size:11px}
    td,th{border-bottom:1px solid #E3E1DA;padding:6px 8px;text-align:left}
    tr:first-child td{font-weight:600;background:#F7F6F2}
    .summary{margin-top:14px;font-size:12px;color:#747872}
  </style></head><body>
  <div class="brand">FRYZ</div>
  <h1>${table.title}</h1>
  <div style="color:#747872;font-size:12px">${businessName}</div>
  <table><tr>${table.columns.map((column) => `<td>${column}</td>`).join('')}</tr>${rows}</table>
  ${table.summary?.length ? `<div class="summary">${table.summary.join('<br/>')}</div>` : ''}
  </body></html>`;
}

export function defaultReportRange(): { from: string; to: string } {
  const today = istDate();
  return { from: addDays(today, -6), to: today };
}
