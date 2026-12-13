-- Review/run once AFTER 006. Names/IDs come from the database, not request fields.
alter table private.room_queue_items
  add column added_by uuid references auth.users(id) on delete set null,
  add column added_name text,
  add column added_at timestamptz not null default statement_timestamp();
create table private.room_queue_current (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  id uuid not null,
  source_ref text not null,
  added_by uuid references auth.users(id) on delete set null,
  added_name text
);
create table private.room_queue_versions (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  rev bigint not null default 0
);
revoke all on private.room_queue_current, private.room_queue_versions from public, anon, authenticated;

create function private.queue_member_name(p_room_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce((select username from public.account_profiles where id = auth.uid()),
    (select nickname from public.room_members where room_id = p_room_id and user_id = auth.uid() and left_at is null), 'สมาชิก');
$$;
create function private.notify_queue_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_room uuid; v_channel uuid; v_rev bigint;
begin
  v_room := case when tg_op = 'DELETE' then old.room_id else new.room_id end;
  select channel_id into v_channel from public.rooms where id = v_room;
  if not found then return null; end if;
  insert into private.room_queue_versions(room_id, rev) values (v_room, 1)
  on conflict (room_id) do update set rev = private.room_queue_versions.rev + 1 returning rev into v_rev;
  perform realtime.send(jsonb_build_object('roomId', v_room, 'queueRev', v_rev),
    'sync_queue', 'room:' || v_channel::text || ':state', true);
  return null;
end;
$$;
create trigger notify_queue_items after insert or update or delete on private.room_queue_items
for each row execute function private.notify_queue_changed();
create trigger notify_queue_current after insert or update or delete on private.room_queue_current
for each row execute function private.notify_queue_changed();
create function private.clear_replaced_queue_current()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.state->'source' is distinct from old.state->'source' then
    delete from private.room_queue_current where room_id = new.id;
  end if;
  return null;
end;
$$;
create trigger clear_replaced_queue_current after update of state on public.rooms
for each row execute function private.clear_replaced_queue_current();

create or replace function private.queue_response(p_room_id uuid, p_applied boolean default true)
returns jsonb language sql volatile security definer set search_path = '' as $$
  select jsonb_build_object('applied', p_applied, 'state', r.state,
    'queueRev', coalesce((select rev from private.room_queue_versions where room_id = r.id), 0),
    'current', (select jsonb_build_object('id', c.id, 'addedBy', c.added_by, 'addedName', c.added_name)
      from private.room_queue_current c where c.room_id = r.id and c.source_ref = r.state->'source'->>'ref'),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'source', q.source,
      'startAt', q.start_at, 'addedBy', q.added_by, 'addedName', q.added_name) order by q.sequence)
      from private.room_queue_items q where q.room_id = r.id), '[]'::jsonb))
  from public.rooms r where r.id = p_room_id;
$$;

create or replace function public.enqueue_room_youtube(
  p_room_id uuid, p_request_id uuid, p_video_id text, p_title text, p_start_at double precision default 0
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_room public.rooms; v_source jsonb; v_name text;
begin
  select * into v_room from public.rooms where id = p_room_id for update;
  if not found or not private.is_room_member(p_room_id)
    or not exists (select 1 from auth.users where id = auth.uid() and is_anonymous is false) then
    raise exception using errcode = '42501', message = 'Registered room member required';
  end if;
  if p_request_id is null or p_video_id is null or p_video_id !~ '^[A-Za-z0-9_-]{11}$'
    or p_title is null or length(p_title) > 120 or p_start_at is null
    or not (p_start_at between 0 and 9007199254740991) then
    raise exception using errcode = '22023', message = 'Invalid queue item';
  end if;
  if exists (select 1 from private.room_queue_requests where id = p_request_id) then
    return private.queue_response(p_room_id, false);
  end if;
  if (select count(*) from private.room_queue_items where room_id = p_room_id) >= 50 then
    raise exception using errcode = '54000', message = 'Queue is full';
  end if;
  v_name := private.queue_member_name(p_room_id);
  v_source := jsonb_strip_nulls(jsonb_build_object('provider', 'youtube', 'ref', p_video_id, 'title', nullif(btrim(p_title), '')));
  insert into private.room_queue_requests values (p_request_id, p_room_id);
  if v_room.state->'source' = 'null'::jsonb or exists (select 1 from private.room_queue_completion
    where room_id = p_room_id and finished_rev = (v_room.state->>'rev')::bigint) then
    update public.rooms set state = jsonb_build_object(
      'source', v_source, 'status', 'playing', 'position', p_start_at,
      'anchorAt', floor(extract(epoch from clock_timestamp()) * 1000),
      'rev', (v_room.state->>'rev')::bigint + 1, 'by', auth.uid()
    ), updated_at = clock_timestamp() where id = p_room_id;
    delete from private.room_queue_completion where room_id = p_room_id;
    insert into private.room_queue_current values (p_room_id, p_request_id, p_video_id, auth.uid(), v_name)
    on conflict (room_id) do update set id = excluded.id, source_ref = excluded.source_ref,
      added_by = excluded.added_by, added_name = excluded.added_name;
  else
    insert into private.room_queue_items(id, room_id, source, start_at, added_by, added_name)
    values (p_request_id, p_room_id, v_source, p_start_at, auth.uid(), v_name);
  end if;
  return private.queue_response(p_room_id);
end;
$$;
create or replace function public.advance_room_queue(
  p_room_id uuid, p_expected_rev bigint, p_finished boolean default false, p_position double precision default 0
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_room public.rooms; v_next private.room_queue_items;
begin
  select * into v_room from public.rooms where id = p_room_id for update;
  if not found or not private.can_control_room(p_room_id) or (p_finished and v_room.host_id <> auth.uid()) then
    raise exception using errcode = '42501', message = 'Room controller required';
  end if;
  if p_expected_rev is null or p_finished is null or p_position is null
    or not (p_position between 0 and 9007199254740991) then
    raise exception using errcode = '22023', message = 'Invalid queue command';
  end if;
  if (v_room.state->>'rev')::bigint <> p_expected_rev then return private.queue_response(p_room_id, false); end if;
  if p_finished and (v_room.state->>'status' <> 'playing' or v_room.state->'source'->>'provider' <> 'youtube') then
    return private.queue_response(p_room_id, false);
  end if;
  select * into v_next from private.room_queue_items where room_id = p_room_id order by sequence limit 1;
  if not found and not p_finished then return private.queue_response(p_room_id, false); end if;
  if not found then
    update public.rooms set state = jsonb_build_object('source', v_room.state->'source',
      'status', 'paused', 'position', p_position, 'anchorAt', floor(extract(epoch from clock_timestamp()) * 1000),
      'rev', p_expected_rev + 1, 'by', auth.uid()), updated_at = clock_timestamp() where id = p_room_id;
    insert into private.room_queue_completion values (p_room_id, p_expected_rev + 1)
    on conflict (room_id) do update set finished_rev = excluded.finished_rev;
  else
    delete from private.room_queue_items where id = v_next.id;
    delete from private.room_queue_completion where room_id = p_room_id;
    update public.rooms set state = jsonb_build_object('source', v_next.source, 'status', 'playing',
      'position', v_next.start_at, 'anchorAt', floor(extract(epoch from clock_timestamp()) * 1000),
      'rev', p_expected_rev + 1, 'by', auth.uid()), updated_at = clock_timestamp() where id = p_room_id;
    insert into private.room_queue_current values (p_room_id, v_next.id, v_next.source->>'ref', v_next.added_by, v_next.added_name)
    on conflict (room_id) do update set id = excluded.id, source_ref = excluded.source_ref,
      added_by = excluded.added_by, added_name = excluded.added_name;
  end if;
  return private.queue_response(p_room_id);
end;
$$;
create or replace function public.remove_room_queue_item(p_room_id uuid, p_item_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.rooms where id = p_room_id for update;
  if not private.is_room_member(p_room_id) or not (
    private.can_control_room(p_room_id) or exists (select 1 from private.room_queue_items
      where room_id = p_room_id and id = p_item_id and added_by = auth.uid())
  ) then raise exception using errcode = '42501', message = 'Queue owner or controller required'; end if;
  delete from private.room_queue_items where room_id = p_room_id and id = p_item_id;
  return private.queue_response(p_room_id);
end;
$$;
create function public.dismiss_room_queue_current(p_room_id uuid, p_expected_rev bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_room public.rooms;
begin
  select * into v_room from public.rooms where id = p_room_id for update;
  if not found or not private.can_control_room(p_room_id) then
    raise exception using errcode = '42501', message = 'Room controller required';
  end if;
  if p_expected_rev is null or (v_room.state->>'rev')::bigint <> p_expected_rev then
    return private.queue_response(p_room_id, false);
  end if;
  if exists (select 1 from private.room_queue_items where room_id = p_room_id) then
    return public.advance_room_queue(p_room_id, p_expected_rev, false, 0);
  end if;
  delete from private.room_queue_current where room_id = p_room_id;
  delete from private.room_queue_completion where room_id = p_room_id;
  update public.rooms set state = jsonb_build_object('source', null, 'status', 'paused', 'position', 0,
    'anchorAt', floor(extract(epoch from clock_timestamp()) * 1000), 'rev', p_expected_rev + 1, 'by', auth.uid()),
    updated_at = clock_timestamp() where id = p_room_id;
  return private.queue_response(p_room_id);
end;
$$;

-- Members can search/enqueue; this never grants shared playback/skip control.
create or replace function public.allow_youtube_room_search(p_room_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_hits integer;
  v_day text := to_char(statement_timestamp() at time zone 'America/Los_Angeles', 'YYYY-MM-DD');
begin
  if v_user is null or not private.is_room_member(p_room_id)
    or not exists (select 1 from auth.users where id = v_user and is_anonymous is false) then
    raise exception using errcode = '42501', message = 'Registered room member required';
  end if;
  delete from private.youtube_search_limits where window_at < statement_timestamp() - interval '3 days';
  insert into private.youtube_search_limits(bucket, window_at, hits) values ('user:' || v_user::text, statement_timestamp(), 1)
  on conflict (bucket) do update set
    window_at = case when private.youtube_search_limits.window_at <= statement_timestamp() - interval '1 minute'
      then statement_timestamp() else private.youtube_search_limits.window_at end,
    hits = case when private.youtube_search_limits.window_at <= statement_timestamp() - interval '1 minute'
      then 1 else least(private.youtube_search_limits.hits + 1, 100000) end returning hits into v_hits;
  if v_hits > 20 then return 'rate'; end if;
  insert into private.youtube_search_limits(bucket, window_at, hits) values ('day:' || v_day, statement_timestamp(), 1)
  on conflict (bucket) do update set hits = least(private.youtube_search_limits.hits + 1, 100000) returning hits into v_hits;
  if v_hits > 80 then return 'budget'; end if;
  return 'ok';
end;
$$;
revoke all on function private.queue_member_name(uuid), private.notify_queue_changed(),
  private.clear_replaced_queue_current() from public, anon, authenticated;
revoke all on function public.dismiss_room_queue_current(uuid,bigint) from public, anon, authenticated;
grant execute on function public.dismiss_room_queue_current(uuid,bigint) to authenticated;
