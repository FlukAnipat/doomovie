-- Review and run this migration ONLY on an existing project. Do not rerun setup.sql.
create table public.account_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  created_at timestamptz not null default clock_timestamp()
);
alter table public.account_profiles enable row level security;
revoke all on public.account_profiles from public, anon, authenticated;
grant select on public.account_profiles to authenticated;
create policy "account owners read their own profile" on public.account_profiles
  for select to authenticated using (id = (select auth.uid()));

create function private.register_account_username()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_name text := lower(btrim(new.raw_user_meta_data->>'username'));
  v_existing text;
begin
  select username into v_existing from public.account_profiles where id = new.id;
  if v_existing is not null then
    if v_name is distinct from v_existing then
      raise exception using errcode = '22023', message = 'Username cannot be changed';
    end if;
    return new;
  end if;
  if v_name is null then return new; end if;
  if v_name !~ '^[a-z0-9_]{3,20}$' then
    raise exception using errcode = '22023', message = 'Invalid username';
  end if;
  insert into public.account_profiles(id, username) values (new.id, v_name);
  return new;
end;
$$;
revoke all on function private.register_account_username() from public, anon, authenticated;
create trigger doomovie_register_username after insert or update of raw_user_meta_data on auth.users
  for each row execute function private.register_account_username();

-- Never expose email lookup or the limiter to anon/authenticated API callers.
create table private.account_login_limits (
  bucket text primary key,
  window_at timestamptz not null,
  hits integer not null
);
revoke all on private.account_login_limits from public, anon, authenticated;
create function public.consume_account_login(p_ip_key text, p_identifier_key text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_key text;
  v_hits integer;
  v_allowed boolean := true;
begin
  if p_ip_key is null or p_identifier_key is null
    or p_ip_key !~ '^[a-f0-9]{64}$' or p_identifier_key !~ '^[a-f0-9]{64}$' then
    raise exception using errcode = '22023', message = 'Invalid limiter key';
  end if;
  -- Bounded retention; keys are keyed digests, never raw email/username/IP.
  delete from private.account_login_limits where window_at < statement_timestamp() - interval '1 day';
  foreach v_key in array array['ip:' || p_ip_key, 'identity:' || p_identifier_key] loop
    insert into private.account_login_limits(bucket, window_at, hits)
    values (v_key, statement_timestamp(), 1)
    on conflict (bucket) do update set
      window_at = case when private.account_login_limits.window_at <= statement_timestamp() - interval '10 minutes'
        then statement_timestamp() else private.account_login_limits.window_at end,
      hits = case when private.account_login_limits.window_at <= statement_timestamp() - interval '10 minutes'
        then 1 else least(private.account_login_limits.hits + 1, 100000) end
    returning hits into v_hits;
    if v_hits > (case when v_key like 'ip:%' then 30 else 10 end) then v_allowed := false; end if;
  end loop;
  return v_allowed;
end;
$$;
create function public.account_login_email(p_username text)
returns text language sql stable security definer set search_path = ''
as $$
  select u.email from public.account_profiles p join auth.users u on u.id = p.id
  where p.username = p_username and u.is_anonymous is false;
$$;
create function public.account_auth_ready()
returns boolean language sql stable security invoker set search_path = ''
as $$ select true; $$;
revoke all on function public.consume_account_login(text,text), public.account_login_email(text), public.account_auth_ready()
  from public, anon, authenticated;
grant execute on function public.consume_account_login(text,text), public.account_login_email(text), public.account_auth_ready()
  to service_role;

-- Preserve old rows/host IDs, but reject creating/joining NEW memberships as anonymous.
-- Registered status is checked in auth.users, not editable user_metadata or a stale JWT.
create function private.require_account_for_room_insert()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if auth.role() = 'authenticated' and not exists (
    select 1 from auth.users where id = auth.uid() and is_anonymous is false
  ) then
    raise exception using errcode = '42501', message = 'กรุณาสมัครสมาชิกและเข้าสู่ระบบก่อน';
  end if;
  return new;
end;
$$;
revoke all on function private.require_account_for_room_insert() from public, anon, authenticated;
create trigger doomovie_account_create_room before insert on public.rooms
  for each row execute function private.require_account_for_room_insert();
create trigger doomovie_account_join_room before insert on public.room_members
  for each row execute function private.require_account_for_room_insert();
