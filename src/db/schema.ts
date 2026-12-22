import { sql } from 'drizzle-orm';
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

/**
 * Local SQLite schema (Drizzle). Mirrors the D1 cloud schema in workers/schema.sql.
 * Money is integer paise. Timestamps are ISO-8601 UTC strings.
 */

const id = () => text('id').primaryKey();
const ts = (name: string) => text(name);

export const businesses = sqliteTable('businesses', {
  id: id(),
  name: text('name').notNull(),
  cartName: text('cart_name'),
  logoUri: text('logo_uri'),
  phone: text('phone'),
  email: text('email'),
  address: text('address'),
  landmark: text('landmark'),
  mapsUrl: text('maps_url'),
  latitude: text('latitude'),
  longitude: text('longitude'),
  createdAt: ts('created_at').notNull(),
  updatedAt: ts('updated_at').notNull(),
});

export const businessSettings = sqliteTable(
  'business_settings',
  {
    businessId: text('business_id').notNull(),
    key: text('key').notNull(),
    value: text('value'),
    updatedAt: ts('updated_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.businessId, t.key] })],
);

export const users = sqliteTable('users', {
  id: id(),
  businessId: text('business_id').notNull(),
  name: text('name').notNull(),
  email: text('email'),
  phone: text('phone'),
  role: text('role').notNull(), // admin | manager
  pinHash: text('pin_hash').notNull(),
  pinSalt: text('pin_salt').notNull(),
  active: integer('active').notNull().default(1),
  createdAt: ts('created_at').notNull(),
  updatedAt: ts('updated_at').notNull(),
});

export const permissions = sqliteTable(
  'permissions',
  {
    id: id(),
    businessId: text('business_id').notNull(),
    userId: text('user_id').notNull(),
    permissionKey: text('permission_key').notNull(),
    allowed: integer('allowed').notNull(),
    updatedAt: ts('updated_at').notNull(),
  },
  (t) => [uniqueIndex('ux_permissions_user_key').on(t.userId, t.permissionKey)],
);

export const devices = sqliteTable('devices', {
  id: id(),
  businessId: text('business_id').notNull(),
  name: text('name').notNull(),
  platform: text('platform'),
  model: text('model'),
  lastSyncAt: ts('last_sync_at'),
  createdAt: ts('created_at').notNull(),
});

export const categories = sqliteTable('categories', {
  id: id(),
  businessId: text('business_id').notNull(),
  name: text('name').notNull(),
  color: text('color'),
  sortOrder: integer('sort_order').notNull().default(0),
  active: integer('active').notNull().default(1),
  updatedAt: ts('updated_at').notNull(),
});

export const menuItems = sqliteTable(
  'menu_items',
  {
    id: id(),
    businessId: text('business_id').notNull(),
    categoryId: text('category_id'),
    name: text('name').notNull(),
    sku: text('sku'),
    description: text('description'),
    pricePaise: integer('price_paise').notNull(),
    compareAtPricePaise: integer('compare_at_price_paise'),
    costPaise: integer('cost_paise').notNull().default(0),
    gstRate: integer('gst_rate').notNull().default(5), // percent, e.g. 5
    imageUri: text('image_uri'),
    isActive: integer('is_active').notNull().default(1),
    isFavourite: integer('is_favourite').notNull().default(0),
    sortOrder: integer('sort_order').notNull().default(0),
    prepMinutes: integer('prep_minutes').notNull().default(8),
    batchCapacity: integer('batch_capacity').notNull().default(4),
    createdAt: ts('created_at').notNull(),
    updatedAt: ts('updated_at').notNull(),
  },
  (t) => [index('ix_menu_business').on(t.businessId, t.categoryId)],
);

export const itemVariants = sqliteTable('item_variants', {
  id: id(),
  businessId: text('business_id').notNull(),
  menuItemId: text('menu_item_id').notNull(),
  name: text('name').notNull(),
  priceDeltaPaise: integer('price_delta_paise').notNull().default(0),
  isDefault: integer('is_default').notNull().default(0),
  active: integer('active').notNull().default(1),
});

export const addOns = sqliteTable('add_ons', {
  id: id(),
  businessId: text('business_id').notNull(),
  name: text('name').notNull(),
  pricePaise: integer('price_paise').notNull().default(0),
  active: integer('active').notNull().default(1),
});

export const orders = sqliteTable(
  'orders',
  {
    id: id(),
    businessId: text('business_id').notNull(),
    deviceId: text('device_id').notNull(),
    tokenNo: integer('token_no').notNull(),
    businessDate: text('business_date').notNull(),
    status: text('status').notNull(), // open | preparing | ready | completed | cancelled
    paymentStatus: text('payment_status').notNull(), // pending | partially_paid | paid | refunded | partially_refunded
    workflow: text('workflow').notNull(), // immediate | postpaid
    subtotalPaise: integer('subtotal_paise').notNull().default(0),
    discountPaise: integer('discount_paise').notNull().default(0),
    taxPaise: integer('tax_paise').notNull().default(0),
    totalPaise: integer('total_paise').notNull().default(0),
    paidPaise: integer('paid_paise').notNull().default(0),
    refundedPaise: integer('refunded_paise').notNull().default(0),
    customerId: text('customer_id'),
    customerName: text('customer_name'),
    notes: text('notes'),
    invoiceNo: text('invoice_no'),
    qrToken: text('qr_token').notNull(),
    createdBy: text('created_by').notNull(),
    createdByName: text('created_by_name'),
    createdAt: ts('created_at').notNull(),
    updatedAt: ts('updated_at').notNull(),
    closedAt: ts('closed_at'),
    syncStatus: text('sync_status').notNull().default('pending'), // pending | synced | failed
    idempotencyKey: text('idempotency_key').notNull(),
    version: integer('version').notNull().default(1),
  },
  (t) => [
    index('ix_orders_date').on(t.businessId, t.businessDate, t.status),
    index('ix_orders_sync').on(t.syncStatus),
    uniqueIndex('ux_orders_token').on(t.businessId, t.businessDate, t.tokenNo),
    uniqueIndex('ux_orders_qr').on(t.qrToken),
    uniqueIndex('ux_orders_idem').on(t.idempotencyKey),
  ],
);

export const orderItems = sqliteTable(
  'order_items',
  {
    id: id(),
    orderId: text('order_id').notNull(),
    menuItemId: text('menu_item_id').notNull(),
    name: text('name').notNull(),
    qty: integer('qty').notNull(),
    unitPricePaise: integer('unit_price_paise').notNull(),
    discountPaise: integer('discount_paise').notNull().default(0),
    gstRate: integer('gst_rate').notNull().default(0),
    lineTotalPaise: integer('line_total_paise').notNull(),
    taxPaise: integer('tax_paise').notNull().default(0),
    variantName: text('variant_name'),
    addonsJson: text('addons_json'),
    notes: text('notes'),
    createdAt: ts('created_at').notNull(),
    removedAt: ts('removed_at'),
  },
  (t) => [index('ix_order_items_order').on(t.orderId)],
);

export const orderEvents = sqliteTable('order_events', {
  id: id(),
  orderId: text('order_id').notNull(),
  type: text('type').notNull(),
  dataJson: text('data_json'),
  actorId: text('actor_id'),
  actorName: text('actor_name'),
  createdAt: ts('created_at').notNull(),
});

export const orderItemAdditions = sqliteTable('order_item_additions', {
  id: id(),
  orderId: text('order_id').notNull(),
  addedTotalPaise: integer('added_total_paise').notNull(),
  itemCount: integer('item_count').notNull(),
  actorId: text('actor_id'),
  note: text('note'),
  createdAt: ts('created_at').notNull(),
});

export const payments = sqliteTable(
  'payments',
  {
    id: id(),
    orderId: text('order_id').notNull(),
    businessId: text('business_id').notNull(),
    amountPaise: integer('amount_paise').notNull(),
    method: text('method').notNull(), // cash | upi | card | split
    reference: text('reference'),
    status: text('status').notNull(), // captured | refunded | partially_refunded
    createdBy: text('created_by').notNull(),
    createdAt: ts('created_at').notNull(),
    syncStatus: text('sync_status').notNull().default('pending'),
    idempotencyKey: text('idempotency_key').notNull(),
    note: text('note'),
  },
  (t) => [uniqueIndex('ux_payments_idem').on(t.idempotencyKey), index('ix_payments_order').on(t.orderId)],
);

export const invoices = sqliteTable('invoices', {
  id: id(),
  businessId: text('business_id').notNull(),
  orderId: text('order_id').notNull(),
  invoiceNo: text('invoice_no').notNull(),
  tokenNo: integer('token_no').notNull(),
  totalPaise: integer('total_paise').notNull(),
  taxablePaise: integer('taxable_paise').notNull(),
  taxPaise: integer('tax_paise').notNull(),
  issuedAt: ts('issued_at').notNull(),
  status: text('status').notNull().default('issued'),
  immutable: integer('immutable').notNull().default(1),
  lastPrintedAt: ts('last_printed_at'),
});

export const gstSettings = sqliteTable('gst_settings', {
  businessId: text('business_id').primaryKey(),
  enabled: integer('enabled').notNull().default(0),
  gstin: text('gstin'),
  inclusive: integer('inclusive').notNull().default(0),
  cgstRate: integer('cgst_rate').notNull().default(0),
  sgstRate: integer('sgst_rate').notNull().default(0),
  igstRate: integer('igst_rate').notNull().default(0),
  invoicePrefix: text('invoice_prefix').notNull().default('FRZ'),
  nextInvoiceNo: integer('next_invoice_no').notNull().default(1),
  placeOfSupply: text('place_of_supply').default('Karnataka'),
});

export const customers = sqliteTable(
  'customers',
  {
    id: id(),
    businessId: text('business_id').notNull(),
    name: text('name').notNull(),
    phone: text('phone'),
    notes: text('notes'),
    createdAt: ts('created_at').notNull(),
    updatedAt: ts('updated_at').notNull(),
  },
  (t) => [index('ix_customers_business').on(t.businessId, t.phone)],
);

export const ingredients = sqliteTable('ingredients', {
  id: id(),
  businessId: text('business_id').notNull(),
  name: text('name').notNull(),
  sku: text('sku'),
  unit: text('unit').notNull().default('g'), // g | kg | ml | l | packet | piece
  stockMilli: integer('stock_milli').notNull().default(0),
  minStockMilli: integer('min_stock_milli').notNull().default(0),
  unitCostPaise: integer('unit_cost_paise').notNull().default(0),
  supplierId: text('supplier_id'),
  createdAt: ts('created_at').notNull(),
  updatedAt: ts('updated_at').notNull(),
});

export const recipes = sqliteTable('recipes', {
  id: id(),
  businessId: text('business_id').notNull(),
  menuItemId: text('menu_item_id').notNull(),
  name: text('name'),
  active: integer('active').notNull().default(1),
  notes: text('notes'),
  createdAt: ts('created_at').notNull(),
});

export const recipeItems = sqliteTable('recipe_items', {
  id: id(),
  recipeId: text('recipe_id').notNull(),
  ingredientId: text('ingredient_id').notNull(),
  qtyMilli: integer('qty_milli').notNull(),
});

export const inventoryMovements = sqliteTable(
  'inventory_movements',
  {
    id: id(),
    businessId: text('business_id').notNull(),
    ingredientId: text('ingredient_id').notNull(),
    type: text('type').notNull(), // opening | purchase | sale | wastage | damage | adjustment | manual | reversal
    qtyMilli: integer('qty_milli').notNull(),
    unitCostPaise: integer('unit_cost_paise').notNull().default(0),
    valuePaise: integer('value_paise').notNull().default(0),
    refType: text('ref_type'),
    refId: text('ref_id'),
    note: text('note'),
    actorId: text('actor_id'),
    createdAt: ts('created_at').notNull(),
    syncStatus: text('sync_status').notNull().default('pending'),
  },
  (t) => [
    index('ix_movements_ingredient').on(t.ingredientId, t.createdAt),
    uniqueIndex('ux_movements_ref').on(t.refType, t.refId, t.ingredientId, t.type),
  ],
);

export const suppliers = sqliteTable('suppliers', {
  id: id(),
  businessId: text('business_id').notNull(),
  name: text('name').notNull(),
  phone: text('phone'),
  address: text('address'),
  notes: text('notes'),
  active: integer('active').notNull().default(1),
  createdAt: ts('created_at').notNull(),
  updatedAt: ts('updated_at').notNull(),
});

export const purchases = sqliteTable('purchases', {
  id: id(),
  businessId: text('business_id').notNull(),
  supplierId: text('supplier_id'),
  supplierName: text('supplier_name'),
  invoiceNo: text('invoice_no'),
  purchaseDate: text('purchase_date').notNull(),
  totalPaise: integer('total_paise').notNull(),
  paidPaise: integer('paid_paise').notNull().default(0),
  paymentMethod: text('payment_method'),
  status: text('status').notNull().default('paid'), // paid | unpaid | partial
  notes: text('notes'),
  createdBy: text('created_by'),
  createdAt: ts('created_at').notNull(),
  updatedAt: ts('updated_at').notNull(),
  syncStatus: text('sync_status').notNull().default('pending'),
});

export const purchaseItems = sqliteTable('purchase_items', {
  id: id(),
  purchaseId: text('purchase_id').notNull(),
  ingredientId: text('ingredient_id').notNull(),
  ingredientName: text('ingredient_name'),
  qtyMilli: integer('qty_milli').notNull(),
  unit: text('unit'),
  unitCostPaise: integer('unit_cost_paise').notNull(),
  totalPaise: integer('total_paise').notNull(),
});

export const expenseCategories = sqliteTable('expense_categories', {
  id: id(),
  businessId: text('business_id').notNull(),
  name: text('name').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  active: integer('active').notNull().default(1),
});

export const expenses = sqliteTable(
  'expenses',
  {
    id: id(),
    businessId: text('business_id').notNull(),
    categoryId: text('category_id'),
    categoryName: text('category_name'),
    title: text('title').notNull(),
    amountPaise: integer('amount_paise').notNull(),
    expenseDate: text('expense_date').notNull(),
    description: text('description'),
    paymentMethod: text('payment_method').notNull().default('cash'),
    receiptUri: text('receipt_uri'),
    status: text('status').notNull().default('approved'), // pending | approved | rejected
    createdBy: text('created_by'),
    createdByName: text('created_by_name'),
    createdAt: ts('created_at').notNull(),
    syncStatus: text('sync_status').notNull().default('pending'),
  },
  (t) => [index('ix_expenses_date').on(t.businessId, t.expenseDate)],
);

export const employees = sqliteTable('employees', {
  id: id(),
  businessId: text('business_id').notNull(),
  name: text('name').notNull(),
  phone: text('phone'),
  designation: text('designation'),
  joinedOn: text('joined_on'),
  monthlySalaryPaise: integer('monthly_salary_paise').notNull().default(0),
  dailyWagePaise: integer('daily_wage_paise').notNull().default(0),
  active: integer('active').notNull().default(1),
  createdAt: ts('created_at').notNull(),
  updatedAt: ts('updated_at').notNull(),
});

export const attendance = sqliteTable(
  'attendance',
  {
    id: id(),
    businessId: text('business_id').notNull(),
    employeeId: text('employee_id').notNull(),
    date: text('date').notNull(),
    status: text('status').notNull(), // present | absent | half_day | leave
    note: text('note'),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [uniqueIndex('ux_attendance_employee_day').on(t.employeeId, t.date)],
);

export const salaryRecords = sqliteTable('salary_records', {
  id: id(),
  businessId: text('business_id').notNull(),
  employeeId: text('employee_id').notNull(),
  period: text('period').notNull(),
  type: text('type').notNull().default('salary'), // salary | advance
  basePaise: integer('base_paise').notNull().default(0),
  advancesPaise: integer('advances_paise').notNull().default(0),
  deductionsPaise: integer('deductions_paise').notNull().default(0),
  netPaise: integer('net_paise').notNull(),
  paidOn: text('paid_on'),
  status: text('status').notNull().default('paid'),
  note: text('note'),
  createdBy: text('created_by'),
  createdAt: ts('created_at').notNull(),
  syncStatus: text('sync_status').notNull().default('pending'),
});

export const forecasts = sqliteTable('forecasts', {
  id: id(),
  businessId: text('business_id').notNull(),
  forDate: text('for_date').notNull(),
  metric: text('metric').notNull(),
  value: integer('value').notNull(),
  confidence: text('confidence').notNull(),
  basis: text('basis'),
  generatedAt: ts('generated_at').notNull(),
});

export const syncQueue = sqliteTable(
  'sync_queue',
  {
    id: id(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    op: text('op').notNull(),
    payload: text('payload'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: ts('next_attempt_at').notNull(),
    lastError: text('last_error'),
    createdAt: ts('created_at').notNull(),
    updatedAt: ts('updated_at').notNull(),
  },
  (t) => [index('ix_sync_queue_next').on(t.nextAttemptAt)],
);

export const auditLogs = sqliteTable(
  'audit_logs',
  {
    id: id(),
    businessId: text('business_id').notNull(),
    actorId: text('actor_id'),
    actorName: text('actor_name'),
    action: text('action').notNull(),
    entityType: text('entity_type'),
    entityId: text('entity_id'),
    detailsJson: text('details_json'),
    createdAt: ts('created_at').notNull(),
  },
  (t) => [index('ix_audit_business').on(t.businessId, t.createdAt)],
);

export const tokenReservations = sqliteTable('token_reservations', {
  id: id(),
  businessId: text('business_id').notNull(),
  deviceId: text('device_id').notNull(),
  businessDate: text('business_date').notNull(),
  blockStart: integer('block_start').notNull(),
  blockEnd: integer('block_end').notNull(),
  nextNo: integer('next_no').notNull(),
  createdAt: ts('created_at').notNull(),
});

export const schemaSql = sql.raw;
