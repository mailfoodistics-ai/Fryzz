-- The staff role of each email, kept next to the login.
--
-- The cart data says orders and menu. The role says who the person is: owner,
-- manager, waiter or kitchen. It lives on its own so the owner can give a role
-- to any email that already has a Supabase login, and so one sign-in read
-- gives the right screen on every phone.
--
-- Run this once in the Supabase SQL editor.

create table if not exists public.cloud_staff_roles (
  business_id uuid not null references public.cloud_businesses(id) on delete cascade,
  email text not null,
  role text not null check (role in ('admin', 'manager', 'waiter', 'kitchen')),
  updated_at timestamptz not null default now(),
  primary key (business_id, email)
);

-- The server sets the time, so phone clocks do not matter.
create or replace function public.touch_cloud_staff_roles()
returns trigger
language plpgsql
as $$
begin
  new.email = lower(new.email);
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_touch_cloud_staff_roles on public.cloud_staff_roles;
create trigger trg_touch_cloud_staff_roles
  before insert or update on public.cloud_staff_roles
  for each row execute function public.touch_cloud_staff_roles();

alter table public.cloud_staff_roles enable row level security;

drop policy if exists cloud_staff_roles_member_all on public.cloud_staff_roles;
create policy cloud_staff_roles_member_all on public.cloud_staff_roles
  for all to authenticated
  using (public.is_cloud_business_member(business_id))
  with check (public.is_cloud_business_member(business_id));

grant select, insert, update, delete on public.cloud_staff_roles to authenticated;
