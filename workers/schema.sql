-- FRYZ cloud schema (Cloudflare D1 / SQLite).
-- Mirrors the local schema. Every business record keeps its UUID and business_id.

CREATE TABLE IF NOT EXISTS businesses (
  id TEXT PRIMARY KEY,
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

CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  name TEXT NOT NULL,
  platform TEXT,
  model TEXT,
  token_hash TEXT NOT NULL,
  last_sync_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS token_blocks (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  business_date TEXT NOT NULL,
  block_start INTEGER NOT NULL,
  block_end INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_token_blocks_day ON token_blocks(business_id, business_date);

-- Orders and children. Idempotency keys make repeated uploads harmless.
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  device_id TEXT,
  token_no INTEGER NOT NULL,
  business_date TEXT NOT NULL,
  status TEXT NOT NULL,
  payment_status TEXT NOT NULL,
  workflow TEXT,
  subtotal_paise INTEGER NOT NULL DEFAULT 0,
  discount_paise INTEGER NOT NULL DEFAULT 0,
  tax_paise INTEGER NOT NULL DEFAULT 0,
  total_paise INTEGER NOT NULL DEFAULT 0,
  paid_paise INTEGER NOT NULL DEFAULT 0,
  refunded_paise INTEGER NOT NULL DEFAULT 0,
  customer_name TEXT,
  notes TEXT,
  invoice_no TEXT,
  qr_token TEXT NOT NULL UNIQUE,
  created_by TEXT,
  created_by_name TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  closed_at TEXT,
  idempotency_key TEXT NOT NULL UNIQUE,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_cloud_orders_token ON orders(business_id, business_date, token_no);
CREATE INDEX IF NOT EXISTS ix_cloud_orders_date ON orders(business_id, business_date);

CREATE TABLE IF NOT EXISTS order_items (
  id TEXT PRIMARY KEY,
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
CREATE INDEX IF NOT EXISTS ix_cloud_items_order ON order_items(order_id);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  business_id TEXT NOT NULL,
  amount_paise INTEGER NOT NULL,
  method TEXT NOT NULL,
  reference TEXT,
  status TEXT NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL,
  idempotency_key TEXT NOT NULL UNIQUE,
  note TEXT
);
CREATE INDEX IF NOT EXISTS ix_cloud_payments_order ON payments(order_id);

CREATE TABLE IF NOT EXISTS order_events (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  type TEXT NOT NULL,
  data_json TEXT,
  actor_name TEXT,
  created_at TEXT NOT NULL
);

-- Kitchen work queue mirrored from devices.
CREATE TABLE IF NOT EXISTS kitchen_batches (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  business_date TEXT NOT NULL,
  menu_item_id TEXT NOT NULL,
  item_name TEXT NOT NULL,
  qty INTEGER NOT NULL,
  wasted_qty INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS kitchen_portions (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  order_item_id TEXT NOT NULL,
  menu_item_id TEXT NOT NULL,
  item_name TEXT NOT NULL,
  qty INTEGER NOT NULL,
  status TEXT NOT NULL,
  allocated_by TEXT,
  allocated_at TEXT NOT NULL,
  handed_by TEXT,
  handed_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_cloud_portions_order ON kitchen_portions(order_id);

CREATE TABLE IF NOT EXISTS kitchen_waste (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  batch_id TEXT NOT NULL,
  qty INTEGER NOT NULL,
  reason TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  title TEXT NOT NULL,
  amount_paise INTEGER NOT NULL,
  expense_date TEXT NOT NULL,
  category_name TEXT,
  payment_method TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS purchases (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  supplier_name TEXT,
  purchase_date TEXT NOT NULL,
  total_paise INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS salary_records (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  period TEXT NOT NULL,
  net_paise INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

-- Raw upload log for audit and replay.
CREATE TABLE IF NOT EXISTS sync_log (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  device_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  op TEXT NOT NULL,
  payload TEXT,
  received_at TEXT NOT NULL
);
