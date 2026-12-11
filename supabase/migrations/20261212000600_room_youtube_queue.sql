-- Review/run after 005. Shared YouTube queue; never fetches external media.
create table private.room_queue_items (
  id uuid primary key,
  room_id uuid not null references public.rooms(id) on delete cascade,
  sequence bigint generated always as identity,
  source jsonb not null check (private.is_valid_source(source) and source->>'provider' = 'youtube'),
  start_at double precision not null check (start_at between 0 and 9007199254740991)
);
create index room_queue_order on private.room_queue_items(room_id, sequence);
create table private.room_queue_requests (
  id uuid primary key,
  room_id uuid not null references public.rooms(id) on delete cascade
);
create table private.room_queue_completion (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  finished_rev bigint not null
);
revoke all on private.room_queue_items, private.room_queue_requests, private.room_queue_completion from public, anon, authenticated;

create function private.queue_response(p_room_id uuid, p_applied boolean default true)
returns jsonb language sql volatile security definer set search_path = '' as $$
  select jsonb_build_object('applied', p_applied, 'state', r.state, 'items',
    coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'source', q.source, 'startAt', q.start_at) order by q.sequence)
      from private.room_queue_items q where q.room_id = p_room_id), '[]'::jsonb))
  from public.rooms r where r.id = p_room_id;
$$;
create function public.room_queue(p_room_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_room_member(p_room_id) then
    raise exception using errcode = '42501', message = 'Room membership required';
  end if;
  return private.queue_response(p_room_id);
end;
$$;
create function public.enqueue_room_youtube(
  p_room_id uuid, p_request_id uuid, p_video_id text, p_title text, p_start_at double precision default 0
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_room public.rooms;
  v_source jsonb;
begin
  select * into v_room from public.rooms where id = p_room_id for update;
  if not found or not private.can_control_room(p_room_id) then
    raise exception using errcode = '42501', message = 'Room controller required';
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
  v_source := jsonb_strip_nulls(jsonb_build_object('provider', 'youtube', 'ref', p_video_id, 'title', nullif(btrim(p_title), '')));
  insert into private.room_queue_requests values (p_request_id, p_room_id);
  if v_room.state->'source' = 'null'::jsonb or exists (
    select 1 from private.room_queue_completion where room_id = p_room_id
      and finished_rev = (v_room.state->>'rev')::bigint
  ) then
    update public.rooms set state = jsonb_build_object(
      'source', v_source, 'status', 'playing', 'position', p_start_at,
      'anchorAt', floor(extract(epoch from clock_timestamp()) * 1000),
      'rev', (v_room.state->>'rev')::bigint + 1, 'by', auth.uid()
    ), updated_at = clock_timestamp() where id = p_room_id;
    delete from private.room_queue_completion where room_id = p_room_id;
  else
    insert into private.room_queue_items(id, room_id, source, start_at)
    values (p_request_id, p_room_id, v_source, p_start_at);
  end if;
  return private.queue_response(p_room_id);
end;
$$;
create function public.advance_room_queue(
  p_room_id uuid, p_expected_rev bigint, p_finished boolean default false, p_position double precision default 0
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_room public.rooms;
  v_next private.room_queue_items;
begin
  select * into v_room from public.rooms where id = p_room_id for update;
  if not found or not private.can_control_room(p_room_id)
    or (p_finished and v_room.host_id <> auth.uid()) then
    raise exception using errcode = '42501', message = 'Room controller required';
  end if;
  if p_expected_rev is null or p_finished is null or p_position is null
    or not (p_position between 0 and 9007199254740991) then
    raise exception using errcode = '22023', message = 'Invalid queue command';
  end if;
  if (v_room.state->>'rev')::bigint <> p_expected_rev then
    return private.queue_response(p_room_id, false);
  end if;
  if p_finished and (v_room.state->>'status' <> 'playing' or v_room.state->'source'->>'provider' <> 'youtube') then
    return private.queue_response(p_room_id, false);
  end if;
  select * into v_next from private.room_queue_items where room_id = p_room_id order by sequence limit 1;
  if not found and not p_finished then return private.queue_response(p_room_id, false); end if;
  if not found then
    update public.rooms set state = jsonb_build_object(
      'source', v_room.state->'source', 'status', 'paused', 'position', p_position,
      'anchorAt', floor(extract(epoch from clock_timestamp()) * 1000), 'rev', p_expected_rev + 1, 'by', auth.uid()
    ), updated_at = clock_timestamp() where id = p_room_id;
    insert into private.room_queue_completion values (p_room_id, p_expected_rev + 1)
    on conflict (room_id) do update set finished_rev = excluded.finished_rev;
  else
    delete from private.room_queue_items where id = v_next.id;
    delete from private.room_queue_completion where room_id = p_room_id;
    update public.rooms set state = jsonb_build_object(
      'source', v_next.source, 'status', 'playing', 'position', v_next.start_at,
      'anchorAt', floor(extract(epoch from clock_timestamp()) * 1000), 'rev', p_expected_rev + 1, 'by', auth.uid()
    ), updated_at = clock_timestamp() where id = p_room_id;
  end if;
  return private.queue_response(p_room_id);
end;
$$;
create function public.remove_room_queue_item(p_room_id uuid, p_item_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.rooms where id = p_room_id for update;
  if not private.can_control_room(p_room_id) then
    raise exception using errcode = '42501', message = 'Room controller required';
  end if;
  delete from private.room_queue_items where room_id = p_room_id and id = p_item_id;
  return private.queue_response(p_room_id);
end;
$$;
revoke all on function private.queue_response(uuid,boolean) from public, anon, authenticated;
revoke all on function public.room_queue(uuid), public.enqueue_room_youtube(uuid,uuid,text,text,double precision),
  public.advance_room_queue(uuid,bigint,boolean,double precision), public.remove_room_queue_item(uuid,uuid) from public, anon, authenticated;
grant execute on function public.room_queue(uuid), public.enqueue_room_youtube(uuid,uuid,text,text,double precision),
  public.advance_room_queue(uuid,bigint,boolean,double precision), public.remove_room_queue_item(uuid,uuid) to authenticated;
