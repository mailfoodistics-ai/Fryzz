-- Authenticated, tenant-scoped daily SQLite snapshots.
-- The mobile app uses only the Supabase anon key plus a user session; never ship a service-role key.
create extension if not exists pgcrypto;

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
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1 from public.cloud_business_members m
    where m.business_id = target_business_id and m.user_id = auth.uid()
  );
$$;

create or replace function public.create_cloud_business(business_name text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  new_business_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Sign in is required.';
  end if;
  if length(trim(coalesce(business_name, ''))) = 0 then
    raise exception 'Business name is required.';
  end if;
  insert into public.cloud_businesses (name) values (trim(business_name)) returning id into new_business_id;
  insert into public.cloud_business_members (business_id, user_id, role) values (new_business_id, auth.uid(), 'owner');
  return new_business_id;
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

create table if not exists public.cloud_snapshot_chunks (
  run_id uuid not null references public.cloud_snapshot_runs(id) on delete cascade,
  table_name text not null,
  chunk_index integer not null,
  rows jsonb not null,
  primary key (run_id, table_name, chunk_index)
);

create index if not exists ix_cloud_snapshot_runs_business_date
  on public.cloud_snapshot_runs (business_id, snapshot_date desc);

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
grant execute on function public.is_cloud_business_member(uuid) to authenticated;
