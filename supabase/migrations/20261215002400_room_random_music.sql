-- Apply after 023. Opt-in random continuation; normal final-song clearing stays default.
create table private.room_random_music (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  enabled boolean not null default false,
  revision integer not null default 0,
  lease_until timestamptz,
  lease_id uuid
);
revoke all on private.room_random_music from public,anon,authenticated;
create function public.room_random_mode(p_room_id uuid,p_enabled boolean default null,p_revision integer default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_mode private.room_random_music;
begin
  perform private.require_reward_account();
  if not private.is_room_member(p_room_id) then raise insufficient_privilege; end if;
  if p_enabled is not null then
    if not exists(select 1 from public.rooms where id=p_room_id and host_id=auth.uid()) then raise insufficient_privilege; end if;
    insert into private.room_random_music(room_id) values(p_room_id) on conflict do nothing;
    update private.room_random_music set enabled=p_enabled,revision=revision+1,
      lease_until=case when p_enabled then lease_until else null end
      where room_id=p_room_id and revision=p_revision returning * into v_mode;
    if not found then raise exception using errcode='40001',message='Random mode changed'; end if;
  else
    select * into v_mode from private.room_random_music where room_id=p_room_id;
  end if;
  return jsonb_build_object('enabled',coalesce(v_mode.enabled,false),'revision',coalesce(v_mode.revision,0));
end;
$$;
create function public.claim_room_random(p_room_id uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_room public.rooms; v_id uuid;
begin
  perform private.require_reward_account();
  select * into v_room from public.rooms where id=p_room_id for update;
  if not found or v_room.host_id<>auth.uid() or not private.is_room_member(p_room_id) then raise insufficient_privilege; end if;
  if not private.source_is_enabled('youtube') or v_room.state->'source'<>'null'::jsonb
    or exists(select 1 from private.room_queue_items where room_id=p_room_id)
    or exists(select 1 from private.screen_sessions where room_id=p_room_id and heartbeat_at>statement_timestamp()-interval '30 seconds')
    then return null; end if;
  update private.room_random_music set lease_id=gen_random_uuid(),lease_until=clock_timestamp()+interval '30 seconds'
    where room_id=p_room_id and enabled and (lease_until is null or lease_until<clock_timestamp())
    returning lease_id into v_id;
  return v_id;
end;
$$;
revoke all on function public.room_random_mode(uuid,boolean,integer),public.claim_room_random(uuid) from public,anon;
grant execute on function public.room_random_mode(uuid,boolean,integer),public.claim_room_random(uuid) to authenticated;
