-- Review/run once AFTER 007. Finishing the last song returns the room to empty.
-- Keep the room lock, controller authorization and revision CAS from 007.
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
    delete from private.room_queue_current where room_id = p_room_id;
    delete from private.room_queue_completion where room_id = p_room_id;
    update public.rooms set state = jsonb_build_object('source', null,
      'status', 'paused', 'position', 0, 'anchorAt', floor(extract(epoch from clock_timestamp()) * 1000),
      'rev', p_expected_rev + 1, 'by', auth.uid()), updated_at = clock_timestamp() where id = p_room_id;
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
