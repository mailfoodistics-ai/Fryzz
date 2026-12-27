-- One shared copy of the cart data.
-- Every phone writes its changed rows here and reads the other rows live.
-- Run this once in the Supabase SQL editor. The app keeps using the old
-- snapshot sync until this table exists.

create table if not exists public.cloud_rows (
  business_id uuid not null references public.cloud_businesses(id) on delete cascade,
  table_name text not null,
  row_id text not null,
  data jsonb not null default '{}'::jsonb,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (business_id, table_name, row_id)
);

create index if not exists ix_cloud_rows_updated
  on public.cloud_rows (business_id, updated_at);

-- The server sets the time, so phones with different clocks still read every
-- change. The app never sends this column.
create or replace function public.touch_cloud_rows()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_touch_cloud_rows on public.cloud_rows;
create trigger trg_touch_cloud_rows
  before insert or update on public.cloud_rows
  for each row execute function public.touch_cloud_rows();

alter table public.cloud_rows enable row level security;

drop policy if exists cloud_rows_member_all on public.cloud_rows;
create policy cloud_rows_member_all on public.cloud_rows
  for all to authenticated
  using (public.is_cloud_business_member(business_id))
  with check (public.is_cloud_business_member(business_id));

grant select, insert, update, delete on public.cloud_rows to authenticated;

-- The app reads new and changed rows through Supabase Realtime.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'cloud_rows'
  ) then
    alter publication supabase_realtime add table public.cloud_rows;
  end if;
end
$$;
