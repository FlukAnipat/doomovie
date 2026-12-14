-- Review/apply after 012. Existing installations must not rerun setup.sql.
-- The profile role is the single authority; usernames and editable metadata
-- never grant administrative access.
create type public.account_role as enum ('user', 'admin');
alter table public.account_profiles
  add column role public.account_role not null default 'user';

-- Preserve previously granted administrators. Keep the legacy table as an
-- archive, but it is no longer read for authorization after this migration.
update public.account_profiles p set role = 'admin'
where exists (select 1 from private.app_admins a where a.user_id = p.id);

-- Existing clients have SELECT only, but protect the role independently too
-- in case an owner later adds direct profile-edit grants.
revoke insert, update on public.account_profiles from public, anon, authenticated;
create function private.protect_account_role() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('anon', 'authenticated', 'authenticator') then
    if tg_op = 'INSERT' then
      if new.role is distinct from 'user'::public.account_role then
        raise insufficient_privilege;
      end if;
    elsif new.role is distinct from old.role then
      raise insufficient_privilege;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.protect_account_role() from public, anon, authenticated;
create trigger protect_account_role before insert or update of role on public.account_profiles
for each row execute function private.protect_account_role();

create or replace function private.is_app_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.account_profiles p join auth.users u on u.id = p.id
    where p.id = auth.uid() and p.role = 'admin' and u.is_anonymous is false
  );
$$;
revoke all on function private.is_app_admin() from public, anon, authenticated;

create or replace function public.my_profile() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from auth.users where id = auth.uid() and is_anonymous is false)
    then raise insufficient_privilege; end if;
  return (select jsonb_build_object('username', p.username,
    'displayName', coalesce(p.display_name, p.username), 'avatarPath', p.avatar_path,
    'role', p.role, 'avatarUpload', s.avatar_upload, 'announcement', s.announcement)
    from public.account_profiles p cross join private.app_settings s where p.id = auth.uid());
end;
$$;
revoke all on function public.my_profile() from public, anon;
grant execute on function public.my_profile() to authenticated;
