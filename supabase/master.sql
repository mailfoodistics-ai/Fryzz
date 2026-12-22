-- FRYZ single-file Supabase setup: Auth tenancy, complete SQLite snapshot archive,
-- tenant-safe access policies, and server-side business analytics.
-- Apply in the Supabase SQL Editor. Mobile clients use only the anon key + Auth;
-- NEVER put a service_role key in the app.

begin;
create extension if not exists pgcrypto;

-- Workspace membership is separate from local FRYZ email accounts.
create table if not exists public.cloud_businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.cloud_business_members (
  business_id uuid not null references public.cloud_businesses(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'member')),
  created_at timestamptz not null default now(),
  primary key (business_id, user_id)
);

create or replace function public.is_cloud_business_member(target_business_id uuid)
returns boolean
language sql stable security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.cloud_business_members m
    where m.business_id = target_business_id and m.user_id = auth.uid()
  );
$$;

create or replace function public.create_cloud_business(business_name text)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare new_business_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in is required.'; end if;
  if length(trim(coalesce(business_name, ''))) = 0 then raise exception 'Business name is required.'; end if;
  insert into public.cloud_businesses (name) values (trim(business_name)) returning id into new_business_id;
  insert into public.cloud_business_members (business_id, user_id, role) values (new_business_id, auth.uid(), 'owner');
  return new_business_id;
end;
$$;

-- Immutable-in-practice, versioned snapshots. A failed later upload does not
-- replace a previously completed run. Snapshot rows preserve all SQLite tables
-- except the volatile sync queue, cloud credentials, and
-- per-device sync bookkeeping. The users table retains only password hashes/salts,
-- never readable passwords.
-- Owner adds a manager to the workspace using the manager's Supabase email.
-- The owner adds the manager in the app, which creates the Supabase Auth
-- account and sends a verification email. The manager must verify it first.
create or replace function public.add_cloud_member_by_email(target_business_id uuid, member_email text)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  target_user_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in is required.'; end if;
  if not exists (
    select 1 from public.cloud_business_members m
    where m.business_id = target_business_id and m.user_id = auth.uid() and m.role = 'owner'
  ) then
    raise exception 'Only the owner can add members.';
  end if;
  select id into target_user_id from auth.users
    where lower(email) = lower(trim(coalesce(member_email, ''))) limit 1;
  if target_user_id is null then
    raise exception 'No Supabase account uses that email. Ask them to sign up first.';
  end if;
  insert into public.cloud_business_members (business_id, user_id, role)
    values (target_business_id, target_user_id, 'member')
    on conflict (business_id, user_id) do nothing;
  return target_user_id;
end;
$$;

-- Owner removes a manager from the workspace by email. The Supabase Auth
-- account itself stays; delete it from the Supabase dashboard if needed.
create or replace function public.remove_cloud_member_by_email(target_business_id uuid, member_email text)
returns uuid
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  target_user_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in is required.'; end if;
  if not exists (
    select 1 from public.cloud_business_members m
    where m.business_id = target_business_id and m.user_id = auth.uid() and m.role = 'owner'
  ) then
    raise exception 'Only the owner can remove members.';
  end if;
  select id into target_user_id from auth.users
    where lower(email) = lower(trim(coalesce(member_email, ''))) limit 1;
  if target_user_id is null then return null; end if;
  if target_user_id = auth.uid() then raise exception 'The owner cannot remove their own account.'; end if;
  delete from public.cloud_business_members
    where business_id = target_business_id and user_id = target_user_id and role = 'member';
  return target_user_id;
end;
$$;

create table if not exists public.cloud_snapshot_runs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.cloud_businesses(id) on delete cascade,
  device_id text not null,
  snapshot_date date not null,
  content_sha256 text not null,
  status text not null default 'uploading' check (status in ('uploading', 'complete')),
  row_count integer not null default 0,
  chunk_count integer not null default 0,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists ix_cloud_snapshot_runs_business_date
  on public.cloud_snapshot_runs (business_id, snapshot_date desc, completed_at desc);
create index if not exists ix_cloud_snapshot_runs_device_date
  on public.cloud_snapshot_runs (business_id, device_id, snapshot_date desc);

create table if not exists public.cloud_snapshot_chunks (
  run_id uuid not null references public.cloud_snapshot_runs(id) on delete cascade,
  table_name text not null,
  chunk_index integer not null,
  rows jsonb not null check (jsonb_typeof(rows) = 'array'),
  primary key (run_id, table_name, chunk_index)
);

create index if not exists ix_cloud_snapshot_chunks_table_run
  on public.cloud_snapshot_chunks (table_name, run_id);

-- RLS: authenticated members can only access the workspace(s) they belong to.
alter table public.cloud_businesses enable row level security;
alter table public.cloud_business_members enable row level security;
alter table public.cloud_snapshot_runs enable row level security;
alter table public.cloud_snapshot_chunks enable row level security;

drop policy if exists cloud_businesses_member_select on public.cloud_businesses;
create policy cloud_businesses_member_select on public.cloud_businesses
  for select to authenticated using (public.is_cloud_business_member(id));
drop policy if exists cloud_members_self_select on public.cloud_business_members;
create policy cloud_members_self_select on public.cloud_business_members
  for select to authenticated using (user_id = auth.uid());
drop policy if exists cloud_members_business_select on public.cloud_business_members;
create policy cloud_members_business_select on public.cloud_business_members
  for select to authenticated using (public.is_cloud_business_member(business_id));
drop policy if exists cloud_runs_member_select on public.cloud_snapshot_runs;
create policy cloud_runs_member_select on public.cloud_snapshot_runs
  for select to authenticated using (public.is_cloud_business_member(business_id));
drop policy if exists cloud_runs_member_insert on public.cloud_snapshot_runs;
create policy cloud_runs_member_insert on public.cloud_snapshot_runs
  for insert to authenticated with check (public.is_cloud_business_member(business_id));
drop policy if exists cloud_runs_member_update on public.cloud_snapshot_runs;
create policy cloud_runs_member_update on public.cloud_snapshot_runs
  for update to authenticated using (public.is_cloud_business_member(business_id))
  with check (public.is_cloud_business_member(business_id));
drop policy if exists cloud_chunks_member_select on public.cloud_snapshot_chunks;
create policy cloud_chunks_member_select on public.cloud_snapshot_chunks
  for select to authenticated using (
    exists (select 1 from public.cloud_snapshot_runs r where r.id = run_id and public.is_cloud_business_member(r.business_id))
  );
drop policy if exists cloud_chunks_member_insert on public.cloud_snapshot_chunks;
create policy cloud_chunks_member_insert on public.cloud_snapshot_chunks
  for insert to authenticated with check (
    exists (select 1 from public.cloud_snapshot_runs r where r.id = run_id and public.is_cloud_business_member(r.business_id))
  );
drop policy if exists cloud_chunks_member_delete on public.cloud_snapshot_chunks;
create policy cloud_chunks_member_delete on public.cloud_snapshot_chunks
  for delete to authenticated using (
    exists (select 1 from public.cloud_snapshot_runs r where r.id = run_id and public.is_cloud_business_member(r.business_id))
  );

grant select on public.cloud_businesses, public.cloud_business_members, public.cloud_snapshot_runs, public.cloud_snapshot_chunks to authenticated;
grant insert, update on public.cloud_snapshot_runs to authenticated;
grant insert, delete on public.cloud_snapshot_chunks to authenticated;
grant execute on function public.create_cloud_business(text) to authenticated;
grant execute on function public.add_cloud_member_by_email(uuid, text) to authenticated;
grant execute on function public.is_cloud_business_member(uuid) to authenticated;

-- Select the newest completed full snapshot per device. Older full snapshots
-- remain available for recovery/history but do not double-count analytics.
create or replace view public.cloud_latest_snapshot_per_device
with (security_invoker = true)
as
select distinct on (r.business_id, r.device_id)
  r.id as run_id, r.business_id, r.device_id, r.snapshot_date, r.content_sha256, r.row_count, r.completed_at
from public.cloud_snapshot_runs r
where r.status = 'complete'
order by r.business_id, r.device_id, r.snapshot_date desc, r.completed_at desc, r.created_at desc;

-- Generic row stream over all captured SQLite business tables.
create or replace view public.cloud_snapshot_records
with (security_invoker = true)
as
select l.business_id as cloud_business_id, l.device_id, l.snapshot_date, c.table_name,
       e.ordinality::integer as row_ordinal, e.row_data
from public.cloud_latest_snapshot_per_device l
join public.cloud_snapshot_chunks c on c.run_id = l.run_id
cross join lateral jsonb_array_elements(c.rows) with ordinality as e(row_data, ordinality);

-- Typed relational projections. Amounts remain integer paise; timestamps and
-- business dates are retained in the source snapshot and parsed for reporting.
create or replace view public.cloud_analytics_orders
with (security_invoker = true)
as
select cloud_business_id, device_id,
  row_data->>'id' as order_id,
  row_data->>'business_id' as local_business_id,
  row_data->>'device_id' as source_device_id,
  nullif(row_data->>'business_date', '')::date as business_date,
  nullif(row_data->>'token_no', '')::integer as token_no,
  row_data->>'status' as status,
  row_data->>'payment_status' as payment_status,
  row_data->>'workflow' as workflow,
  coalesce(nullif(row_data->>'subtotal_paise', '')::bigint, 0) as subtotal_paise,
  coalesce(nullif(row_data->>'discount_paise', '')::bigint, 0) as discount_paise,
  coalesce(nullif(row_data->>'tax_paise', '')::bigint, 0) as tax_paise,
  coalesce(nullif(row_data->>'total_paise', '')::bigint, 0) as total_paise,
  coalesce(nullif(row_data->>'paid_paise', '')::bigint, 0) as paid_paise,
  coalesce(nullif(row_data->>'refunded_paise', '')::bigint, 0) as refunded_paise,
  row_data->>'customer_id' as customer_id,
  row_data->>'created_by' as created_by,
  row_data->>'created_at' as created_at,
  row_data->>'closed_at' as closed_at
from public.cloud_snapshot_records where table_name = 'orders';

create or replace view public.cloud_analytics_order_items
with (security_invoker = true)
as
select cloud_business_id, device_id,
  row_data->>'id' as order_item_id,
  row_data->>'order_id' as order_id,
  row_data->>'menu_item_id' as menu_item_id,
  row_data->>'name' as item_name,
  coalesce(nullif(row_data->>'qty', '')::numeric, 0) as qty,
  coalesce(nullif(row_data->>'unit_price_paise', '')::bigint, 0) as unit_price_paise,
  coalesce(nullif(row_data->>'line_total_paise', '')::bigint, 0) as line_total_paise,
  coalesce(nullif(row_data->>'tax_paise', '')::bigint, 0) as tax_paise,
  nullif(row_data->>'removed_at', '') as removed_at
from public.cloud_snapshot_records where table_name = 'order_items';

create or replace view public.cloud_analytics_payments
with (security_invoker = true)
as
select cloud_business_id, device_id,
  row_data->>'id' as payment_id,
  row_data->>'order_id' as order_id,
  row_data->>'method' as method,
  row_data->>'status' as status,
  coalesce(nullif(row_data->>'amount_paise', '')::bigint, 0) as amount_paise,
  row_data->>'created_at' as created_at
from public.cloud_snapshot_records where table_name = 'payments';

create or replace view public.cloud_analytics_expenses
with (security_invoker = true)
as
select cloud_business_id, device_id,
  row_data->>'id' as expense_id,
  row_data->>'title' as title,
  row_data->>'category_name' as category_name,
  nullif(row_data->>'expense_date', '')::date as expense_date,
  row_data->>'payment_method' as payment_method,
  row_data->>'status' as status,
  coalesce(nullif(row_data->>'amount_paise', '')::bigint, 0) as amount_paise
from public.cloud_snapshot_records where table_name = 'expenses';

create or replace view public.cloud_analytics_purchases
with (security_invoker = true)
as
select cloud_business_id, device_id,
  row_data->>'id' as purchase_id,
  row_data->>'supplier_id' as supplier_id,
  row_data->>'supplier_name' as supplier_name,
  nullif(row_data->>'purchase_date', '')::date as purchase_date,
  row_data->>'status' as status,
  coalesce(nullif(row_data->>'total_paise', '')::bigint, 0) as total_paise,
  coalesce(nullif(row_data->>'paid_paise', '')::bigint, 0) as paid_paise
from public.cloud_snapshot_records where table_name = 'purchases';

create or replace view public.cloud_analytics_inventory_movements
with (security_invoker = true)
as
select cloud_business_id, device_id,
  row_data->>'id' as movement_id,
  row_data->>'ingredient_id' as ingredient_id,
  row_data->>'type' as movement_type,
  coalesce(nullif(row_data->>'qty_milli', '')::numeric, 0) as qty_milli,
  coalesce(nullif(row_data->>'value_paise', '')::bigint, 0) as value_paise,
  row_data->>'ref_type' as ref_type,
  row_data->>'ref_id' as ref_id,
  row_data->>'created_at' as created_at
from public.cloud_snapshot_records where table_name = 'inventory_movements';

create or replace view public.cloud_analytics_daily_sales
with (security_invoker = true)
as
select cloud_business_id, business_date,
  count(*) filter (where status <> 'cancelled') as non_cancelled_orders,
  count(*) filter (where status = 'completed') as completed_orders,
  count(*) filter (where status not in ('completed', 'cancelled')) as open_orders,
  coalesce(sum(total_paise) filter (where status = 'completed'), 0)::bigint as completed_sales_paise,
  coalesce(sum(tax_paise) filter (where status = 'completed'), 0)::bigint as tax_paise,
  coalesce(sum(paid_paise - refunded_paise) filter (where status <> 'cancelled'), 0)::bigint as collected_net_paise,
  coalesce(sum(greatest(total_paise - paid_paise + refunded_paise, 0)) filter (where status <> 'cancelled'), 0)::bigint as outstanding_paise
from public.cloud_analytics_orders
where business_date is not null
group by cloud_business_id, business_date;

create or replace view public.cloud_analytics_product_sales
with (security_invoker = true)
as
select o.cloud_business_id, o.business_date, i.menu_item_id, i.item_name,
  sum(i.qty) as units_sold,
  sum(i.line_total_paise)::bigint as sales_paise,
  sum(i.tax_paise)::bigint as tax_paise
from public.cloud_analytics_order_items i
join public.cloud_analytics_orders o
  on o.cloud_business_id = i.cloud_business_id and o.order_id = i.order_id
where o.status = 'completed' and i.removed_at is null and o.business_date is not null
group by o.cloud_business_id, o.business_date, i.menu_item_id, i.item_name;

create or replace view public.cloud_analytics_payment_mix
with (security_invoker = true)
as
select p.cloud_business_id, o.business_date, p.method,
  count(*) as payment_count,
  sum(p.amount_paise)::bigint as captured_paise
from public.cloud_analytics_payments p
join public.cloud_analytics_orders o
  on o.cloud_business_id = p.cloud_business_id and o.order_id = p.order_id
where p.status = 'captured' and o.status <> 'cancelled' and o.business_date is not null
group by p.cloud_business_id, o.business_date, p.method;

create or replace view public.cloud_analytics_daily_expenses
with (security_invoker = true)
as
select cloud_business_id, expense_date,
  coalesce(category_name, 'Uncategorised') as category,
  count(*) as expense_count,
  sum(amount_paise)::bigint as expenses_paise
from public.cloud_analytics_expenses
where expense_date is not null and coalesce(status, 'approved') <> 'rejected'
group by cloud_business_id, expense_date, coalesce(category_name, 'Uncategorised');

create or replace view public.cloud_analytics_daily_stock_cost
with (security_invoker = true)
as
select cloud_business_id,
  (created_at::timestamptz at time zone 'Asia/Kolkata')::date as business_date,
  (sum(abs(value_paise)) filter (where movement_type = 'sale'))::bigint as estimated_cogs_paise,
  (sum(abs(value_paise)) filter (where movement_type in ('wastage', 'damage')))::bigint as wastage_damage_paise
from public.cloud_analytics_inventory_movements
where nullif(created_at, '') is not null
group by cloud_business_id, (created_at::timestamptz at time zone 'Asia/Kolkata')::date;

create or replace view public.cloud_analytics_daily_profit_estimate
with (security_invoker = true)
as
select s.cloud_business_id, s.business_date, s.completed_sales_paise,
  coalesce(e.expenses_paise, 0)::bigint as expenses_paise,
  coalesce(c.estimated_cogs_paise, 0)::bigint as estimated_cogs_paise,
  (s.completed_sales_paise - coalesce(e.expenses_paise, 0) - coalesce(c.estimated_cogs_paise, 0))::bigint as estimated_net_paise,
  coalesce(c.wastage_damage_paise, 0)::bigint as wastage_damage_paise
from public.cloud_analytics_daily_sales s
left join (
  select cloud_business_id, expense_date, sum(expenses_paise)::bigint as expenses_paise
  from public.cloud_analytics_daily_expenses group by cloud_business_id, expense_date
) e on e.cloud_business_id = s.cloud_business_id and e.expense_date = s.business_date
left join public.cloud_analytics_daily_stock_cost c
  on c.cloud_business_id = s.cloud_business_id and c.business_date = s.business_date;

create or replace view public.cloud_analytics_daily_purchases
with (security_invoker = true)
as
select cloud_business_id, purchase_date,
  count(*) as purchase_count,
  sum(total_paise)::bigint as purchased_paise,
  sum(paid_paise)::bigint as paid_paise,
  sum(greatest(total_paise - paid_paise, 0))::bigint as payable_paise
from public.cloud_analytics_purchases
where purchase_date is not null
group by cloud_business_id, purchase_date;

create or replace view public.cloud_analytics_product_margin_estimate
with (security_invoker = true)
as
with catalog as (
  select distinct on (cloud_business_id, (row_data->>'id'))
    cloud_business_id, row_data->>'id' as menu_item_id,
    coalesce(nullif(row_data->>'cost_paise', '')::bigint, 0) as unit_cost_paise
  from public.cloud_snapshot_records
  where table_name = 'menu_items'
  order by cloud_business_id, (row_data->>'id'), snapshot_date desc, device_id
)
select p.cloud_business_id, p.business_date, p.menu_item_id, p.item_name,
  p.units_sold, p.sales_paise,
  coalesce(c.unit_cost_paise, 0)::bigint as unit_cost_paise,
  (p.units_sold * coalesce(c.unit_cost_paise, 0))::bigint as estimated_cost_paise,
  (p.sales_paise - p.units_sold * coalesce(c.unit_cost_paise, 0))::bigint as estimated_margin_paise
from public.cloud_analytics_product_sales p
left join catalog c on c.cloud_business_id = p.cloud_business_id and c.menu_item_id = p.menu_item_id;

create or replace view public.cloud_analytics_latest_stock
with (security_invoker = true)
as
select r.cloud_business_id, r.device_id,
  r.row_data->>'id' as ingredient_id,
  r.row_data->>'name' as ingredient_name,
  r.row_data->>'unit' as unit,
  coalesce(nullif(r.row_data->>'stock_milli', '')::numeric, 0) as stock_milli,
  coalesce(nullif(r.row_data->>'min_stock_milli', '')::numeric, 0) as min_stock_milli,
  coalesce(nullif(r.row_data->>'unit_cost_paise', '')::bigint, 0) as unit_cost_paise,
  coalesce(nullif(r.row_data->>'stock_milli', '')::numeric, 0)
    * coalesce(nullif(r.row_data->>'unit_cost_paise', '')::bigint, 0) / 1000 as stock_value_paise
from public.cloud_snapshot_records r where r.table_name = 'ingredients';

create or replace view public.cloud_analytics_low_stock
with (security_invoker = true)
as
select *, (min_stock_milli - stock_milli) as shortage_milli
from public.cloud_analytics_latest_stock
where min_stock_milli > 0 and stock_milli <= min_stock_milli;

-- Authenticated members can read their business-scoped analytics and raw,
-- tenant-filtered snapshot rows. Views execute with caller RLS policies.
grant select on public.cloud_latest_snapshot_per_device, public.cloud_snapshot_records,
  public.cloud_analytics_orders, public.cloud_analytics_order_items, public.cloud_analytics_payments,
  public.cloud_analytics_expenses, public.cloud_analytics_inventory_movements,
  public.cloud_analytics_purchases,
  public.cloud_analytics_daily_sales, public.cloud_analytics_product_sales,
  public.cloud_analytics_payment_mix, public.cloud_analytics_daily_expenses,
  public.cloud_analytics_daily_purchases, public.cloud_analytics_product_margin_estimate,
  public.cloud_analytics_daily_stock_cost, public.cloud_analytics_daily_profit_estimate,
  public.cloud_analytics_latest_stock, public.cloud_analytics_low_stock to authenticated;

revoke all on function public.create_cloud_business(text) from public, anon;
revoke all on function public.add_cloud_member_by_email(uuid, text) from public, anon;
revoke all on function public.remove_cloud_member_by_email(uuid, text) from public, anon;
revoke all on function public.is_cloud_business_member(uuid) from public, anon;
grant execute on function public.create_cloud_business(text) to authenticated;
grant execute on function public.add_cloud_member_by_email(uuid, text) to authenticated;
grant execute on function public.remove_cloud_member_by_email(uuid, text) to authenticated;
grant execute on function public.is_cloud_business_member(uuid) to authenticated;

commit;
