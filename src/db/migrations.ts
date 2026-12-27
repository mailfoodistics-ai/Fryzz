/**
 * Local schema migrations. Each version runs once, tracked in PRAGMA user_version.
 * Keep every entry append-only; never edit a released version.
 */

export const MIGRATIONS: string[] = [
  // v1 - initial schema
  `
CREATE TABLE IF NOT EXISTS businesses (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  cart_name TEXT,
  logo_uri TEXT,
  phone TEXT,
  email TEXT,
  address TEXT,
  landmark TEXT,
  maps_url TEXT,
  latitude TEXT,
  longitude TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS business_settings (
  business_id TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (business_id, key)
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  role TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  pin_salt TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS roles (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  name TEXT NOT NULL,
  is_system INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS permissions (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  permission_key TEXT NOT NULL,
  allowed INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_permissions_user_key ON permissions(user_id, permission_key);

CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  name TEXT NOT NULL,
  platform TEXT,
  model TEXT,
  last_sync_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  name TEXT NOT NULL,
  color TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS menu_items (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  category_id TEXT,
  name TEXT NOT NULL,
  sku TEXT,
  description TEXT,
  price_paise INTEGER NOT NULL,
  cost_paise INTEGER NOT NULL DEFAULT 0,
  gst_rate INTEGER NOT NULL DEFAULT 5,
  image_uri TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  is_favourite INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_menu_business ON menu_items(business_id, category_id);

CREATE TABLE IF NOT EXISTS item_variants (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  menu_item_id TEXT NOT NULL,
  name TEXT NOT NULL,
  price_delta_paise INTEGER NOT NULL DEFAULT 0,
  is_default INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS add_ons (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  name TEXT NOT NULL,
  price_paise INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  token_no INTEGER NOT NULL,
  business_date TEXT NOT NULL,
  status TEXT NOT NULL,
  payment_status TEXT NOT NULL,
  workflow TEXT NOT NULL,
  subtotal_paise INTEGER NOT NULL DEFAULT 0,
  discount_paise INTEGER NOT NULL DEFAULT 0,
  tax_paise INTEGER NOT NULL DEFAULT 0,
  total_paise INTEGER NOT NULL DEFAULT 0,
  paid_paise INTEGER NOT NULL DEFAULT 0,
  refunded_paise INTEGER NOT NULL DEFAULT 0,
  customer_id TEXT,
  customer_name TEXT,
  notes TEXT,
  invoice_no TEXT,
  qr_token TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_by_name TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  closed_at TEXT,
  sync_status TEXT NOT NULL DEFAULT 'pending',
  idempotency_key TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS ix_orders_date ON orders(business_id, business_date, status);
CREATE INDEX IF NOT EXISTS ix_orders_sync ON orders(sync_status);
CREATE UNIQUE INDEX IF NOT EXISTS ux_orders_token ON orders(business_id, business_date, token_no);
CREATE UNIQUE INDEX IF NOT EXISTS ux_orders_qr ON orders(qr_token);
CREATE UNIQUE INDEX IF NOT EXISTS ux_orders_idem ON orders(idempotency_key);

CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL,
  menu_item_id TEXT NOT NULL,
  name TEXT NOT NULL,
  qty INTEGER NOT NULL,
  unit_price_paise INTEGER NOT NULL,
  discount_paise INTEGER NOT NULL DEFAULT 0,
  gst_rate INTEGER NOT NULL DEFAULT 0,
  line_total_paise INTEGER NOT NULL,
  tax_paise INTEGER NOT NULL DEFAULT 0,
  variant_name TEXT,
  addons_json TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  removed_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_order_items_order ON order_items(order_id);

CREATE TABLE IF NOT EXISTS order_events (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL,
  type TEXT NOT NULL,
  data_json TEXT,
  actor_id TEXT,
  actor_name TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_order_events_order ON order_events(order_id, created_at);

CREATE TABLE IF NOT EXISTS order_item_additions (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL,
  added_total_paise INTEGER NOT NULL,
  item_count INTEGER NOT NULL,
  actor_id TEXT,
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY NOT NULL,
  order_id TEXT NOT NULL,
  business_id TEXT NOT NULL,
  amount_paise INTEGER NOT NULL,
  method TEXT NOT NULL,
  reference TEXT,
  status TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  sync_status TEXT NOT NULL DEFAULT 'pending',
  idempotency_key TEXT NOT NULL,
  note TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_payments_idem ON payments(idempotency_key);
CREATE INDEX IF NOT EXISTS ix_payments_order ON payments(order_id);

CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  invoice_no TEXT NOT NULL,
  token_no INTEGER NOT NULL,
  total_paise INTEGER NOT NULL,
  taxable_paise INTEGER NOT NULL,
  tax_paise INTEGER NOT NULL,
  issued_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'issued',
  immutable INTEGER NOT NULL DEFAULT 1,
  last_printed_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_invoices_order ON invoices(order_id);

CREATE TABLE IF NOT EXISTS gst_settings (
  business_id TEXT PRIMARY KEY NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0,
  gstin TEXT,
  inclusive INTEGER NOT NULL DEFAULT 0,
  cgst_rate INTEGER NOT NULL DEFAULT 0,
  sgst_rate INTEGER NOT NULL DEFAULT 0,
  igst_rate INTEGER NOT NULL DEFAULT 0,
  invoice_prefix TEXT NOT NULL DEFAULT 'FRZ',
  next_invoice_no INTEGER NOT NULL DEFAULT 1,
  place_of_supply TEXT DEFAULT 'Karnataka'
);

CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_customers_business ON customers(business_id, phone);

CREATE TABLE IF NOT EXISTS ingredients (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  name TEXT NOT NULL,
  sku TEXT,
  unit TEXT NOT NULL DEFAULT 'g',
  stock_milli INTEGER NOT NULL DEFAULT 0,
  min_stock_milli INTEGER NOT NULL DEFAULT 0,
  unit_cost_paise INTEGER NOT NULL DEFAULT 0,
  supplier_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS recipes (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  menu_item_id TEXT NOT NULL,
  name TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_recipes_item ON recipes(menu_item_id);

CREATE TABLE IF NOT EXISTS recipe_items (
  id TEXT PRIMARY KEY NOT NULL,
  recipe_id TEXT NOT NULL,
  ingredient_id TEXT NOT NULL,
  qty_milli INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS inventory_movements (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  ingredient_id TEXT NOT NULL,
  type TEXT NOT NULL,
  qty_milli INTEGER NOT NULL,
  unit_cost_paise INTEGER NOT NULL DEFAULT 0,
  value_paise INTEGER NOT NULL DEFAULT 0,
  ref_type TEXT,
  ref_id TEXT,
  note TEXT,
  actor_id TEXT,
  created_at TEXT NOT NULL,
  sync_status TEXT NOT NULL DEFAULT 'pending'
);
CREATE INDEX IF NOT EXISTS ix_movements_ingredient ON inventory_movements(ingredient_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS ux_movements_ref ON inventory_movements(ref_type, ref_id, ingredient_id, type);

CREATE TABLE IF NOT EXISTS suppliers (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  notes TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS purchases (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  supplier_id TEXT,
  supplier_name TEXT,
  invoice_no TEXT,
  purchase_date TEXT NOT NULL,
  total_paise INTEGER NOT NULL,
  paid_paise INTEGER NOT NULL DEFAULT 0,
  payment_method TEXT,
  status TEXT NOT NULL DEFAULT 'paid',
  notes TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  sync_status TEXT NOT NULL DEFAULT 'pending'
);

CREATE TABLE IF NOT EXISTS purchase_items (
  id TEXT PRIMARY KEY NOT NULL,
  purchase_id TEXT NOT NULL,
  ingredient_id TEXT NOT NULL,
  ingredient_name TEXT,
  qty_milli INTEGER NOT NULL,
  unit TEXT,
  unit_cost_paise INTEGER NOT NULL,
  total_paise INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS expense_categories (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  category_id TEXT,
  category_name TEXT,
  title TEXT NOT NULL,
  amount_paise INTEGER NOT NULL,
  expense_date TEXT NOT NULL,
  description TEXT,
  payment_method TEXT NOT NULL DEFAULT 'cash',
  receipt_uri TEXT,
  status TEXT NOT NULL DEFAULT 'approved',
  created_by TEXT,
  created_by_name TEXT,
  created_at TEXT NOT NULL,
  sync_status TEXT NOT NULL DEFAULT 'pending'
);
CREATE INDEX IF NOT EXISTS ix_expenses_date ON expenses(business_id, expense_date);

CREATE TABLE IF NOT EXISTS employees (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  name TEXT NOT NULL,
  phone TEXT,
  designation TEXT,
  joined_on TEXT,
  monthly_salary_paise INTEGER NOT NULL DEFAULT 0,
  daily_wage_paise INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS attendance (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  date TEXT NOT NULL,
  status TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_attendance_employee_day ON attendance(employee_id, date);

CREATE TABLE IF NOT EXISTS salary_records (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  period TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'salary',
  base_paise INTEGER NOT NULL DEFAULT 0,
  advances_paise INTEGER NOT NULL DEFAULT 0,
  deductions_paise INTEGER NOT NULL DEFAULT 0,
  net_paise INTEGER NOT NULL,
  paid_on TEXT,
  status TEXT NOT NULL DEFAULT 'paid',
  note TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  sync_status TEXT NOT NULL DEFAULT 'pending'
);

CREATE TABLE IF NOT EXISTS forecasts (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  for_date TEXT NOT NULL,
  metric TEXT NOT NULL,
  value INTEGER NOT NULL,
  confidence TEXT NOT NULL,
  basis TEXT,
  generated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sync_queue (
  id TEXT PRIMARY KEY NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  op TEXT NOT NULL,
  payload TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT NOT NULL,
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_sync_queue_next ON sync_queue(next_attempt_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  actor_id TEXT,
  actor_name TEXT,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  details_json TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_audit_business ON audit_logs(business_id, created_at);

CREATE TABLE IF NOT EXISTS token_reservations (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  business_date TEXT NOT NULL,
  block_start INTEGER NOT NULL,
  block_end INTEGER NOT NULL,
  next_no INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_token_res_device_day ON token_reservations(device_id, business_date);
`,
  // v2 - drafts, printable log and sync metadata
  `
CREATE TABLE IF NOT EXISTS order_drafts (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  label TEXT,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS print_jobs (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  order_id TEXT,
  template TEXT NOT NULL,
  status TEXT NOT NULL,
  error TEXT,
  created_at TEXT NOT NULL
);
ALTER TABLE businesses ADD COLUMN theme TEXT DEFAULT 'light';
ALTER TABLE users ADD COLUMN last_login_at TEXT;
ALTER TABLE orders ADD COLUMN printed_at TEXT;
`,
  // v3 - indexes for reporting
  `
CREATE INDEX IF NOT EXISTS ix_orders_created ON orders(business_id, created_at);
CREATE INDEX IF NOT EXISTS ix_orders_customer ON orders(customer_id);
CREATE INDEX IF NOT EXISTS ix_order_items_menu ON order_items(menu_item_id);
CREATE INDEX IF NOT EXISTS ix_purchases_date ON purchases(business_id, purchase_date);
CREATE INDEX IF NOT EXISTS ix_salary_employee ON salary_records(employee_id, period);
CREATE INDEX IF NOT EXISTS ix_movements_type ON inventory_movements(business_id, type, created_at);
`,
  // v4 - kitchen work queue: preparation batches, portions and handover
  `
ALTER TABLE menu_items ADD COLUMN prep_minutes INTEGER NOT NULL DEFAULT 8;
ALTER TABLE menu_items ADD COLUMN batch_capacity INTEGER NOT NULL DEFAULT 4;

CREATE TABLE IF NOT EXISTS kitchen_batches (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  business_date TEXT NOT NULL,
  menu_item_id TEXT NOT NULL,
  item_name TEXT NOT NULL,
  qty INTEGER NOT NULL,
  wasted_qty INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'prepared',
  created_by TEXT,
  created_at TEXT NOT NULL,
  sync_status TEXT NOT NULL DEFAULT 'pending'
);
CREATE INDEX IF NOT EXISTS ix_kitchen_batches_item ON kitchen_batches(business_id, menu_item_id, business_date);

CREATE TABLE IF NOT EXISTS kitchen_portions (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  order_item_id TEXT NOT NULL,
  menu_item_id TEXT NOT NULL,
  item_name TEXT NOT NULL,
  qty INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'allocated',
  allocated_by TEXT,
  allocated_at TEXT NOT NULL,
  handed_by TEXT,
  handed_at TEXT,
  sync_status TEXT NOT NULL DEFAULT 'pending'
);
CREATE INDEX IF NOT EXISTS ix_portions_item ON kitchen_portions(order_item_id, status);
CREATE INDEX IF NOT EXISTS ix_portions_batch ON kitchen_portions(batch_id);
CREATE INDEX IF NOT EXISTS ix_portions_order ON kitchen_portions(order_id);
`,
  // v5 - kitchen wastage ledger. Each waste action gets its own id so repeat
  // wastage deducts ingredients again, while sync retries stay safe.
  `
CREATE TABLE IF NOT EXISTS kitchen_waste (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  qty INTEGER NOT NULL,
  reason TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL,
  sync_status TEXT NOT NULL DEFAULT 'pending'
);
CREATE INDEX IF NOT EXISTS ix_kitchen_waste_batch ON kitchen_waste(batch_id);
`,
  // v6 - combo / slashed pricing on menu items
  `
ALTER TABLE menu_items ADD COLUMN compare_at_price_paise INTEGER;
`,
  // v7 - email/password accounts (Supabase auth). The pin_hash and pin_salt
  // columns keep the local password hash used for offline sign-in.
  `
ALTER TABLE users ADD COLUMN email TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS ux_users_email ON users(email);
`,
  // v8 - waiter and kitchen flow. One row per order item says if the kitchen
  // finished it. Orders carry served_at when the waiter hands the token over.
  `
CREATE TABLE IF NOT EXISTS kitchen_item_status (
  id TEXT PRIMARY KEY NOT NULL,
  business_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  order_item_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  updated_by TEXT,
  updated_at TEXT NOT NULL,
  sync_status TEXT NOT NULL DEFAULT 'pending'
);
CREATE INDEX IF NOT EXISTS ix_item_status_order ON kitchen_item_status(order_id);
CREATE INDEX IF NOT EXISTS ix_item_status_item ON kitchen_item_status(order_item_id);
ALTER TABLE orders ADD COLUMN served_at TEXT;
`,
  // v9 - partial quantities. The kitchen can finish 2 of 5 fries, and the
  // waiter can serve 2 now and 3 later. The bill waits for the rest.
  `
ALTER TABLE kitchen_item_status ADD COLUMN done_qty INTEGER NOT NULL DEFAULT 0;
ALTER TABLE kitchen_item_status ADD COLUMN served_qty INTEGER NOT NULL DEFAULT 0;
UPDATE kitchen_item_status
  SET done_qty = COALESCE((SELECT oi.qty FROM order_items oi WHERE oi.id = kitchen_item_status.order_item_id), 1)
  WHERE status = 'done' AND done_qty = 0;
`,
];
