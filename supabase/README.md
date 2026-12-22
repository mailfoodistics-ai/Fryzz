# Supabase cloud snapshots

FRYZ login uses email and password with Supabase Auth. The local `users` table
keeps a hashed copy of the password so the cart still opens offline. When the
owner adds a manager in the Managers page, the app also creates a Supabase Auth
account for that email and sends a verification link. The manager must verify
the email before the first cloud sign-in.

FRYZ continues to use SQLite as its fast, offline-first working database. When
there are no unfinished orders, the app uploads an authenticated, row-preserving
snapshot to Supabase in small chunks. A prior completed snapshot is retained if
a newer upload fails. It never clears SQLite. Local sync markers are acknowledged
only after Supabase marks the complete snapshot stable.

## Setup

1. Apply `master.sql` once in the Supabase SQL Editor. It creates the tenant/RLS
	schema, complete snapshot archive, and analytics views. The timestamped file
	under `migrations/` is the earlier base migration; do not apply it separately
	on a fresh project if you already ran `master.sql`.
2. Enable Supabase Auth email/password sign-in and configure email verification.
3. Set `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` in the
	Expo build environment, then rebuild the app.
4. Log in with the owner email and password. Open **More → Sync**, then create
	or select the business workspace. Use the same cloud account on every device
	that should share the workspace. The owner can add a manager email to the
	workspace with `add_cloud_member_by_email`.

Only the project URL and public anon key belong in the app. **Never ship the
Supabase service-role key.** Access to business snapshots is restricted by
authenticated membership policies in the migration.

Snapshot rows omit local sync credentials and the transient upload queue, but
retain the local `users` table as hashed password values (`pin_hash` and
`pin_salt`). Supabase stores the same hash/salt values as SQLite, never the
readable password. Protect snapshot access accordingly. Each device retains its
local SQLite database and its own daily snapshot; this feature is cloud
archival, not a cloud-to-device restore or multi-device conflict-resolution
system. Do not clear or reset the local database as a day-end operation.

## Cloud data and analytics

The app sends every eligible SQLite table as JSONB row chunks, preserving the
source table and row values. It does not write normalized rows into separate
Supabase business tables. `cloud_snapshot_records` exposes the newest complete
snapshot per device; typed `cloud_analytics_*` views calculate daily sales,
product sales, payment mix, expenses, purchases, stock, estimated COGS, and
estimated margins server-side. Amount columns are integer paise. Profit and
COGS views are estimates based on recorded stock movements and menu cost; they
are not a replacement for statutory/accounting reports. Snapshots contain
business data, so protect workspace membership and Supabase project access.

Available SQL views include:

- `cloud_analytics_daily_sales`: completed sales, tax, payments collected, open orders, and outstanding balances by business date.
- `cloud_analytics_product_sales` and `cloud_analytics_product_margin_estimate`: item quantities/revenue and estimated item margin using the latest menu cost.
- `cloud_analytics_payment_mix`: captured amounts by payment method.
- `cloud_analytics_daily_expenses` and `cloud_analytics_daily_purchases`: daily expense categories and supplier spend/payables.
- `cloud_analytics_latest_stock` and `cloud_analytics_low_stock`: latest ingredient balances and minimum-stock alerts.
- `cloud_analytics_daily_stock_cost` and `cloud_analytics_daily_profit_estimate`: estimated ingredient COGS, recorded wastage/damage, and estimated net after expenses.

For example, the dashboard can query `select * from public.cloud_analytics_daily_sales where cloud_business_id = '<workspace UUID>' order by business_date desc;`.
All money values are paise; divide by 100 for rupees. Estimated margins depend on the latest configured item costs, and estimated daily profit depends on recorded stock movements.

## Android SecureStore native module

`expo-secure-store` is included in the app config. After adding/updating this
native dependency, rebuild and reinstall the Android development app (for
example, run `npx expo run:android`). A Metro refresh cannot add a native module
to an already-installed binary. If the binary lacks it, the app now avoids a
startup crash and keeps the Supabase session in memory only until the native
rebuild; restart will require cloud sign-in again. Offline email and password
login is unaffected.