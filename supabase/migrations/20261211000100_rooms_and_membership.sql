-- Application-owned tables only. No direct client writes: use the narrow RPCs.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated;

create function private.is_valid_source(p_source jsonb)
returns boolean
language plpgsql immutable
set search_path = ''
as $$
declare
  v_provider text;
  v_ref text;
begin
  if p_source is null or p_source = 'null'::jsonb then return true; end if;
  if jsonb_typeof(p_source) <> 'object'
    or octet_length(p_source::text) > 4096
    or p_source - array['provider', 'ref', 'title'] <> '{}'::jsonb
    or jsonb_typeof(p_source->'provider') is distinct from 'string'
    or jsonb_typeof(p_source->'ref') is distinct from 'string'
  then return false; end if;
  if p_source ? 'title' and (
    jsonb_typeof(p_source->'title') is distinct from 'string'
    or char_length(p_source->>'title') not between 1 and 120
  ) then return false; end if;
  v_provider := p_source->>'provider';
  v_ref := p_source->>'ref';
  if char_length(v_ref) not between 1 and 2048 then return false; end if;
  return case v_provider
    when 'youtube' then v_ref ~ '^[A-Za-z0-9_-]{11}$'
    when 'external' then v_ref ~ '^https://([a-z0-9-]+\.)*netflix\.com(:443)?([/?#][^[:space:]\\]*)?$'
    when 'html5' then
      v_ref ~ '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?/[^[:space:]\\]*$'
      or v_ref ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[A-Za-z0-9][A-Za-z0-9_.-]{0,199}\.(mp4|webm)$'
    else false
  end;
end;
$$;

create function private.is_valid_playback(p_state jsonb)
returns boolean
language plpgsql immutable
set search_path = ''
as $$
begin
  if jsonb_typeof(p_state) is distinct from 'object'
    or octet_length(p_state::text) > 8192
    or not (p_state ?& array['source','status','position','anchorAt','rev','by'])
    or p_state - array['source','status','position','anchorAt','rev','by'] <> '{}'::jsonb
    or not private.is_valid_source(p_state->'source')
    or jsonb_typeof(p_state->'status') is distinct from 'string'
    or (p_state->>'status') not in ('playing','paused')
    or jsonb_typeof(p_state->'position') is distinct from 'number'
    or jsonb_typeof(p_state->'anchorAt') is distinct from 'number'
    or jsonb_typeof(p_state->'rev') is distinct from 'number'
    or jsonb_typeof(p_state->'by') is distinct from 'string'
  then return false; end if;
  return (p_state->>'position')::numeric between 0 and 9007199254740991
    and (p_state->>'anchorAt')::numeric between 0 and 9007199254740991
    and (p_state->>'rev')::numeric between 0 and 9007199254740991
    and trunc((p_state->>'rev')::numeric) = (p_state->>'rev')::numeric
    and (p_state->>'by') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and (
      (p_state->'source' <> 'null'::jsonb and p_state->'source'->>'provider' <> 'external')
      or p_state->>'status' = 'paused'
    );
exception when invalid_text_representation or numeric_value_out_of_range then
  return false;
end;
$$;

create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code ~ '^[A-HJ-NP-Z2-9]{6,8}$'),
  host_id uuid not null references auth.users(id) on delete cascade,
  host_only_control boolean not null default true,
  max_members smallint not null default 5 check (max_members = 5),
  -- Rotate when membership is revoked; old authorized sockets get no new state.
  channel_id uuid not null unique default gen_random_uuid(),
  state jsonb not null check (private.is_valid_playback(state)),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp()
);
create index rooms_host_id_idx on public.rooms(host_id);

create table public.room_members (
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  nickname text not null check (char_length(btrim(nickname)) between 1 and 20),
  can_play boolean not null default true,
  joined_at timestamptz not null default clock_timestamp(),
  last_seen_at timestamptz not null default clock_timestamp(),
  left_at timestamptz,
  primary key (room_id, user_id)
);
create index room_members_user_id_idx on public.room_members(user_id);

alter table public.rooms enable row level security;
alter table public.room_members enable row level security;
revoke all on public.rooms, public.room_members from anon, authenticated;
grant select on public.rooms, public.room_members to authenticated;

create function private.is_room_member(p_room_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.room_members m join public.rooms r on r.id = m.room_id
    where m.room_id = p_room_id and m.user_id = (select auth.uid())
      and m.left_at is null
      and (m.user_id = r.host_id or m.last_seen_at > statement_timestamp() - interval '2 minutes')
  );
$$;

create function private.can_control_room(p_room_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.is_room_member(p_room_id) and exists (
    select 1 from public.rooms r where r.id = p_room_id
      and (r.host_id = (select auth.uid()) or not r.host_only_control)
  );
$$;

create policy "members read their rooms"
on public.rooms for select to authenticated
using (private.is_room_member(id));

create policy "members read room membership"
on public.room_members for select to authenticated
using (left_at is null and private.is_room_member(room_id));

-- Internal helper. Call with the room row locked; never exposed over the API.
create function private.expire_room_members(p_room_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_changed integer;
begin
  update public.room_members m
  set left_at = clock_timestamp()
  from public.rooms r
  where r.id = p_room_id and m.room_id = r.id
    and m.user_id <> r.host_id and m.left_at is null
    and m.last_seen_at <= statement_timestamp() - interval '2 minutes';
  get diagnostics v_changed = row_count;
  if v_changed > 0 then
    update public.rooms set channel_id = gen_random_uuid(), updated_at = clock_timestamp()
    where id = p_room_id;
  end if;
end;
$$;

create function public.server_time()
returns timestamptz
language sql volatile security invoker
set search_path = ''
as $$ select clock_timestamp(); $$;

create function public.create_room(p_code text, p_nickname text)
returns public.rooms
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_room public.rooms;
begin
  if v_user is null then raise exception using errcode = '42501', message = 'กรุณาเข้าสู่ระบบก่อน'; end if;
  if p_code is null or p_code !~ '^[A-HJ-NP-Z2-9]{6,8}$'
    or p_nickname is null or char_length(btrim(p_nickname)) not between 1 and 20
  then raise exception using errcode = '22023', message = 'รหัสห้องหรือชื่อเล่นไม่ถูกต้อง'; end if;
  insert into public.rooms(code, host_id, state)
  values (p_code, v_user, jsonb_build_object(
    'source', null, 'status', 'paused', 'position', 0,
    'anchorAt', floor(extract(epoch from clock_timestamp()) * 1000),
    'rev', 0, 'by', v_user
  )) returning * into v_room;
  insert into public.room_members(room_id, user_id, nickname)
  values (v_room.id, v_user, btrim(p_nickname));
  return v_room;
end;
$$;

create function public.join_room(p_code text, p_nickname text)
returns public.rooms
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_room public.rooms;
  v_guests integer;
begin
  if v_user is null then raise exception using errcode = '42501', message = 'กรุณาเข้าสู่ระบบก่อน'; end if;
  if p_code is null or p_code !~ '^[A-HJ-NP-Z2-9]{6,8}$'
    or p_nickname is null or char_length(btrim(p_nickname)) not between 1 and 20
  then raise exception using errcode = '22023', message = 'รหัสห้องหรือชื่อเล่นไม่ถูกต้อง'; end if;
  select * into v_room from public.rooms where code = p_code for update;
  if not found then raise exception using errcode = 'P0002', message = 'ไม่พบห้อง'; end if;
  perform private.expire_room_members(v_room.id);
  -- Reserve one seat for the owner, including while the owner is offline.
  select count(*) into v_guests from public.room_members
  where room_id = v_room.id and user_id <> v_room.host_id
    and user_id <> v_user and left_at is null;
  if v_user <> v_room.host_id and v_guests >= v_room.max_members - 1 then
    raise exception using errcode = 'P0001', message = 'ห้องเต็มแล้ว (สูงสุด 5 คน)';
  end if;
  insert into public.room_members(room_id, user_id, nickname)
  values (v_room.id, v_user, btrim(p_nickname))
  on conflict (room_id, user_id) do update
    set nickname = excluded.nickname, last_seen_at = clock_timestamp(), left_at = null,
      joined_at = case when public.room_members.left_at is null
        then public.room_members.joined_at else clock_timestamp() end;
  select * into v_room from public.rooms where id = v_room.id;
  return v_room;
end;
$$;

create function public.heartbeat_room(p_room_id uuid, p_nickname text, p_can_play boolean)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if not private.is_room_member(p_room_id) then
    raise exception using errcode = '42501', message = 'คุณไม่ได้อยู่ในห้องนี้ กรุณาเข้าห้องใหม่';
  end if;
  if p_nickname is null or char_length(btrim(p_nickname)) not between 1 and 20 or p_can_play is null then
    raise exception using errcode = '22023', message = 'ข้อมูลสมาชิกไม่ถูกต้อง';
  end if;
  perform 1 from public.rooms where id = p_room_id for update;
  perform private.expire_room_members(p_room_id);
  update public.room_members set nickname = btrim(p_nickname),
    can_play = p_can_play, last_seen_at = clock_timestamp()
  where room_id = p_room_id and user_id = auth.uid();
end;
$$;

create function public.leave_room(p_room_id uuid)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  perform 1 from public.rooms where id = p_room_id for update;
  update public.room_members set left_at = clock_timestamp()
  where room_id = p_room_id and user_id = auth.uid() and left_at is null;
  if found then
    update public.rooms set channel_id = gen_random_uuid(), updated_at = clock_timestamp()
    where id = p_room_id;
  end if;
end;
$$;

create function public.set_room_control(p_room_id uuid, p_host_only boolean)
returns public.rooms
language plpgsql security definer
set search_path = ''
as $$
declare v_room public.rooms;
begin
  select * into v_room from public.rooms where id = p_room_id for update;
  if not found or v_room.host_id is distinct from auth.uid()
    or not private.is_room_member(p_room_id)
  then raise exception using errcode = '42501', message = 'เฉพาะเจ้าของห้องเท่านั้นที่ตั้งค่านี้ได้'; end if;
  if p_host_only is null then raise exception using errcode = '22023', message = 'การตั้งค่าไม่ถูกต้อง'; end if;
  update public.rooms set host_only_control = p_host_only, updated_at = clock_timestamp()
  where id = p_room_id returning * into v_room;
  return v_room;
end;
$$;

revoke all on function private.is_valid_source(jsonb),
  private.is_valid_playback(jsonb), private.is_room_member(uuid),
  private.can_control_room(uuid), private.expire_room_members(uuid)
from public, anon, authenticated;
grant execute on function private.is_room_member(uuid), private.can_control_room(uuid)
to authenticated;

revoke all on function public.server_time(), public.create_room(text,text),
  public.join_room(text,text), public.heartbeat_room(uuid,text,boolean),
  public.leave_room(uuid), public.set_room_control(uuid,boolean)
from public, anon, authenticated;
grant execute on function public.server_time(), public.create_room(text,text),
  public.join_room(text,text), public.heartbeat_room(uuid,text,boolean),
  public.leave_room(uuid), public.set_room_control(uuid,boolean)
to authenticated;

-- Used only to refresh channel_id after membership rotation; playback uses Broadcast.
alter publication supabase_realtime add table public.rooms;
