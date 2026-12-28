-- FRYZ: clear all cloud data and start as a fresh app.
-- Run this in the Supabase SQL Editor (as the project owner / postgres role).
-- It removes every business, member, snapshot and shared row. It does NOT
-- delete Supabase Auth accounts; remove those from Authentication -> Users
-- in the Supabase dashboard if you want a fully fresh start.

begin;

-- Remove shared rows first (safe even if the table is missing).
do $$
begin
  if to_regclass('public.cloud_rows') is not null then
    execute 'delete from public.cloud_rows';
  end if;
  if to_regclass('public.cloud_staff_roles') is not null then
    execute 'delete from public.cloud_staff_roles';
  end if;
end
$$;

-- Deleting a business cascades to members, snapshot runs and chunks.
delete from public.cloud_businesses;

commit;

-- After this, every phone starts empty. Open the app, sign in with the owner
-- email, and create a new cloud workspace from More -> Sync.
