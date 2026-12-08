-- Keep profiles.role in sync with auth.users.raw_app_meta_data.role.
--
-- Supabase Auth's admin createUser inserts the auth.users row first and applies
-- app_metadata afterwards, so the insert trigger (handle_new_user) sees no role
-- and defaults the profile to 'student'. This update trigger copies the role
-- across whenever app_metadata changes, and the backfill repairs existing rows.

create or replace function public.sync_profile_role()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  new_role text := new.raw_app_meta_data ->> 'role';
begin
  if new_role in ('instructor', 'student')
     and new_role is distinct from (old.raw_app_meta_data ->> 'role') then
    update public.profiles set role = new_role::user_role where id = new.id;
  end if;
  return new;
end $$;

drop trigger if exists on_auth_user_role_changed on auth.users;
create trigger on_auth_user_role_changed
  after update of raw_app_meta_data on auth.users
  for each row execute function public.sync_profile_role();

-- Repair profiles created before this migration.
update public.profiles p
   set role = (u.raw_app_meta_data ->> 'role')::user_role
  from auth.users u
 where u.id = p.id
   and u.raw_app_meta_data ->> 'role' in ('instructor', 'student')
   and p.role::text is distinct from u.raw_app_meta_data ->> 'role';
