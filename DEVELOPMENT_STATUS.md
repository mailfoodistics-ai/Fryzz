# FRYZ Development Status

Last updated: 19 December 2026

This document records what exists in the app, what changed in the latest refinement, which checks were run, and what is still open.

## 1. What the app is

FRYZ is an Android-first, offline-first point of sale for a two-person food cart.
It runs fully on the phone. A Cloudflare Worker with D1 is the cloud copy.

- Expo SDK 58, React Native 0.88, React 19, TypeScript, Expo Router
- Local SQLite through `expo-sqlite` with a small raw SQL helper (`src/db/client.ts`)
- Zustand for session, cart, theme and sync state
- TanStack Query for screen data
- Drizzle schema mirrors the SQL tables (runtime queries use raw SQL)
- Migrations are an ordered array in `src/db/migrations.ts`, tracked by `PRAGMA user_version`

Money is stored as integer paise. Ids are UUIDs. Token numbers come from per-device blocks.

## 2. Current module map

| Area | Files |
| --- | --- |
| Database | `src/db/client.ts`, `schema.ts`, `migrations.ts` |
| Money, dates, GST, ids | `src/lib/money.ts`, `dates.ts`, `gst.ts`, `ids.ts` |
| Roles and permissions | `src/lib/permissions.ts`, `src/data/auth.ts` |
| Settings | `src/data/settings.ts` (workflow, UPI, printer, receipt, sync, business) |
| Billing and orders | `src/data/orders.ts`, `src/data/tokens.ts`, cart store |
| Kitchen | `src/data/kitchen.ts` |
| Inventory and recipes | `src/data/inventory.ts`, `src/data/menu.ts` |
| Purchases, suppliers, expenses | `src/data/*` screens under `(app)/` |
| Employees, attendance, salary | `src/data/employees.ts` |
| Analytics, reports, exports | `src/data/analytics.ts`, `reports.ts`, `src/lib/exports.ts` |
| Printing | `src/print/templates.ts`, `escpos.ts`, `transport.ts`, `print.ts` |
| Sync | `src/sync/queue.ts`, `src/sync/engine.ts` |
| Cloud | `workers/src/index.ts`, `workers/schema.sql`, `workers/wrangler.toml` |

### Navigation (latest)

Phone bottom tabs: **Home, Billing, Live Orders, Kitchen, More**.
History and Inventory are inside More, together with Dashboard and Reports, Purchases, Suppliers, Expenses, Employees, Customers and Settings.
Tablet shows a wider rail with History and Stock visible.
Routes are not duplicated: each screen has one entry point.

### Screens

`index` (gate), `login`, `onboarding`, `(app)/home`, `billing`, `orders` (Live Orders), `kitchen`,
`history`, `inventory`, `more`, `expenses`, `purchases`, `suppliers`, `employees`, `employee/[id]`,
`customers`, `menu`, `recipes`, `recipe/[id]`, `analytics`, `reports`, `settings`, `business`, `gst`,
`printer`, `receipt-settings`, `permissions`, `devices`, `sync`, `audit`, `backup`, `order/[id]`.

## 3. Changes in this refinement

### Navigation and Home
- New five-tab layout for phones; tablet rail extended.
- Home is the first screen and now works as a command centre: six quick actions (New Bill, New Token, Live Orders, Kitchen, Add Expense, Add Stock), today's sales, order count, active tokens, pending payments, low-stock list and recent orders.
- "New Token" opens Billing with pay-later already selected (`/billing?mode=postpaid`).

### Live Orders
- Dedicated active-token screen with token number, time, items, added-items badge, total, paid, due and handover status.
- Actions: open token, add items, record payment, reprint token, hand over allocated items.
- Completed and cancelled orders leave this list automatically.

### Kitchen work queue
Three views on one screen: **Demand**, **Preparation**, **Token Allocation**.
- Demand adds the remaining quantity of each menu item across all active tokens. Handed-over, completed and cancelled quantities are excluded.
- Batch suggestion uses `batch_capacity` and `prep_minutes` per menu item. Example: 6 needed with capacity 4 suggests 2 batches and shows 4 next.
- Preparation records a real batch. Prepared but unallocated portions are shown per item.
- Allocation assigns portions to a token item. It never exceeds prepared food or what the token still needs.
- Handover marks allocated portions as given to the customer. Handed quantities leave the queue immediately. A token leaves the queue when all its items are handed over.
- Wastage of prepared food is recorded on a separate ledger row and deducts ingredients as `wastage`, not as a customer sale.
- Every action is written to the audit log and the sync queue.

### History
- Finished orders with search by token, item or invoice, date filters, expandable items, payment history, invoice and token reprint.
- Financial records are never deleted by normal order management.

### Orders and tokens
- Adding items to an open token merges identical lines (same item, variant, add-ons and note) instead of creating a new line or a new token.
- New: remove a single item from an open token (`cancelOrderItem`). Totals and payment status are recalculated, kitchen demand drops, and stock is not touched because nothing was sold yet. Items already handed over must go through a refund.
- Order detail screen shows per-item kitchen progress and quick hand over, and offers "Remove item" while nothing is handed over.

### Kitchen and inventory safety
- Ingredient stock is deducted once, when an order is completed or paid immediately. The ledger has a unique index on `(ref_type, ref_id, ingredient_id, type)`, so repeated completion, button taps or sync retries cannot deduct twice.
- Handover and reprints never touch ingredient stock.
- Cancel restores ingredients once.
- Wastage uses `ref_type='kitchen_waste'` with one ledger id per waste action, so a second real waste deducts again, but a retry of the same action does not.

## 4. Database migrations

| Version | Content |
| --- | --- |
| v1 | Core tables: businesses, users, devices, categories, menu items, ingredients, recipes, orders, order items, payments, events, additions, inventory movements, suppliers, purchases, expenses, employees, attendance, salary, customers, audit log, settings, sync queue |
| v2 | Token reservations and per-device blocks |
| v3 | Indexes for reporting and idempotency |
| v4 | Kitchen: `menu_items.prep_minutes`, `menu_items.batch_capacity`, `kitchen_batches`, `kitchen_portions` and indexes |
| v5 | `kitchen_waste` wastage ledger |

Migrations only add tables, columns and indexes. Nothing is dropped and no data is reset.

## 5. Checks that were run

- `npx tsc --noEmit` — **0 errors**.
- `npm test` (`node tests/engine.test.cjs`) — **46 passed, 0 failed**. This runs the real data modules against in-memory SQLite:
  1. Aggregated demand across tokens with the same items.
  2. Prepare a batch and allocate portions to three tokens; over-allocation is refused.
  3. Hand over one item of a two-item token: only that line leaves the queue; the token leaves when the last item is handed over.
  4. Complete a token: it leaves Live Orders.
  5. The completed token appears in History and is found by item search.
  6. Add items to an open token: demand rises, no new token.
  7. Remove one item: demand and totals update; stock unchanged before completion. Cancel an immediate sale: stock returns exactly once.
  8. Stock is not deducted twice: repeated completion, direct duplicate deduction, handover and reprint do not move stock.
  9. Offline queue: order and kitchen changes are queued, one entry per entity.
  10. Wastage deducts ingredients separately; a second waste deducts again; over-waste is refused.
  11. GST: inclusive and exclusive totals, mixed rates, discount handling.
- `npx expo export --platform android` — **exit 0**, bundle exported to `dist/`.
- `npx tsc -p workers --noEmit` — **0 errors**.
- Android debug APK built and installed on the Pixel 5 emulator (API 36). The app opened, onboarding completed, Owner and Manager login worked, and these screens were used by hand: Home, Billing list, Live Orders, Kitchen (prepare, allocate, hand over), History, More.
- Bugs found on the emulator and fixed: status bar overlapped screens (missing SafeAreaProvider), dark-card text was invisible (Home revenue, More user name), Billing header under the status bar, and demo data left every menu item out of stock (demo now adds a restock purchase).
- Simplified flow added (verified on the emulator):
  - Setup is now two steps: logo and cart name, then owner name, email and password.
  - One sign-in page. Managers are added in More → Managers.
  - More has a Menu section: Add menu item (name, optional photo, price).
  - Billing grid is symmetric, shows item photos, and the cart bar sits above the tab bar.
  - Checkout offers two choices: Pay now (cash or UPI) and Pay at end.
  - Both choices send the order to the kitchen as item counts (for example Fries ×10).
  - Kitchen shows one list of item quantities and one card per order with a Done button. Done removes the order from the kitchen.
  - Pay-at-end orders appear in Home → Payments awaiting. Tap the token, show the QR, then tap Paid — finish order.
- Bugs fixed during this pass: cart bar hidden under the tab bar; item grid wrapped to one column; sheet content hidden by the keyboard (KeyboardAvoidingView added).
- In-app update module added: `src/data/appUpdates.ts`, `src/app/(app)/updates.tsx`, Home banner, More entry, and `npm run build:apk` for one APK that works on any Android phone.

## 6. Not tested here

- Running the app on an Android device or emulator. This environment has no device, so screens and gestures were not exercised by hand.
- Bluetooth thermal printing (needs a dev build with the native ESC/POS driver).
- Live sync between two real devices. The worker contract is typed and compiled, but nothing was deployed.
- Cloudflare deployment. `wrangler.toml` still holds `REPLACE_WITH_YOUR_D1_ID`.

## 7. Remaining issues and next steps

1. **Deploy the worker**: create the D1 database, paste its id in `workers/wrangler.toml`, run `wrangler d1 execute fryz-db --file=schema.sql --remote`, set `SETUP_KEY`, then `wrangler deploy`.
2. **Device tests**: two phones (Manager and Admin) with the same business, one offline, then reconnect. Confirm accepted/rejected handling on the Sync screen.
3. **Native build**: EAS or local Gradle build for the printer driver and for Play Store packaging. The app icon is still the default Expo asset.
4. **Hardware printing**: implement the optional `RNBluetoothEscposPrinter` bridge; preview printing works today.
5. **Pull sync**: the worker accepts pushes and serves `/api/orders?date=`. A full incremental pull for a second device is not implemented; two-device use relies on token blocks and reports.
6. **Windows long paths**: this computer's project path is long. Native builds must run from a short path (for example `C:\b`). On a normal short path, `npm run build:apk` works directly. Details are in `RUNBOOK.md`.
7. **Not retested after the last edits**: Billing checkout, the App updates screen and the two-phone sync test still need a hand test.

## 8. Module ownership notes

- `src/data/orders.ts` owns order totals, payments, completion, cancellation and inventory deduction.
- `src/data/kitchen.ts` owns batches, portions, allocation, handover and wastage. It never changes order totals.
- `src/data/inventory.ts` owns ingredients, recipes and the movement ledger.
- `src/sync/queue.ts` collapses repeated changes; `src/sync/engine.ts` pushes with backoff and marks rows synced.
