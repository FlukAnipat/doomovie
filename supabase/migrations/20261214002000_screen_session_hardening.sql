-- Apply after 019, including installations that ran the first 019 draft.
-- Empty rooms have nothing to pause; capture must still be allowed to start.
create or replace function public.start_room_screen(p_room_id uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare v_session uuid; v_room public.rooms;
begin
  perform private.require_reward_account();
  select * into v_room from public.rooms where id=p_room_id for update;
  if not found or v_room.host_id<>auth.uid() or not private.is_room_member(p_room_id) then raise insufficient_privilege; end if;
  if not private.source_is_enabled('screen') then raise insufficient_privilege; end if;
  delete from private.screen_signals where room_id=p_room_id or created_at<statement_timestamp()-interval '5 minutes';
  insert into private.screen_sessions(room_id,owner_id) values(p_room_id,auth.uid())
  on conflict(room_id) do update set id=gen_random_uuid(),owner_id=auth.uid(),heartbeat_at=clock_timestamp()
  returning id into v_session;
  if v_room.state#>>'{source,provider}' in ('html5','youtube') then
    perform private.commit_room_state(p_room_id,(v_room.state->>'rev')::bigint,'paused',
      least(9007199254740991,greatest(0,coalesce((v_room.state->>'position')::double precision,0)
        +case when v_room.state->>'status'='playing' then
          greatest(0,extract(epoch from clock_timestamp())-(v_room.state->>'anchorAt')::double precision/1000)
        else 0 end)),null,false);
  end if;
  return v_session;
end;
$$;
-- Stop always returns boolean; it must remain possible after a member lock.
create or replace function public.stop_room_screen(p_room_id uuid,p_session_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  perform private.require_reward_account();
  if not private.is_room_member(p_room_id) then raise insufficient_privilege; end if;
  delete from private.screen_sessions where room_id=p_room_id and id=p_session_id and owner_id=auth.uid();
  if found then delete from private.screen_signals where room_id=p_room_id and session_id=p_session_id; return true; end if;
  return false;
end;
$$;
-- Optional flag preserves the old client signature, but updated clients no
-- longer renew an orphaned session after their local capture has stopped.
drop function public.room_screen_status(uuid,bigint);
create function public.room_screen_status(p_room_id uuid,p_after bigint default 0,p_live boolean default true) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_session private.screen_sessions;
begin
  perform private.require_reward_account();
  if not private.is_room_member(p_room_id) then raise insufficient_privilege; end if;
  if not private.source_is_enabled('screen') then
    return jsonb_build_object('allowed',false,'session',null,'members','[]'::jsonb,'signals','[]'::jsonb);
  end if;
  select * into v_session from private.screen_sessions where room_id=p_room_id
    and heartbeat_at>statement_timestamp()-interval '30 seconds';
  if not found then return jsonb_build_object('allowed',true,'session',null,'members','[]'::jsonb,'signals','[]'::jsonb); end if;
  if v_session.owner_id=auth.uid() and p_live is true then
    update private.screen_sessions set heartbeat_at=clock_timestamp() where room_id=p_room_id and id=v_session.id;
  end if;
  return jsonb_build_object('allowed',true,'session',jsonb_build_object('id',v_session.id,'owner',v_session.owner_id),
    'members',(select coalesce(jsonb_agg(m.user_id),'[]'::jsonb)
      from public.room_members m join public.rooms r on r.id=m.room_id
      where m.room_id=p_room_id and m.left_at is null
        and (m.user_id=r.host_id or m.last_seen_at>statement_timestamp()-interval '2 minutes')
        and ((select not locked from private.source_access where key='screen')
          or exists(select 1 from public.account_profiles p where p.id=m.user_id and p.role='admin'))),
    'signals',(select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'sender',s.sender,'kind',s.kind,'payload',s.payload) order by s.id),'[]'::jsonb)
      from (select * from private.screen_signals where room_id=p_room_id and session_id=v_session.id
        and recipient=auth.uid() and id>greatest(0,p_after)
        and exists(select 1 from public.room_members m join public.rooms r on r.id=m.room_id
          where m.room_id=p_room_id and m.user_id=sender and m.left_at is null
            and (m.user_id=r.host_id or m.last_seen_at>statement_timestamp()-interval '2 minutes'))
        order by id limit 100) s));
end;
$$;
revoke all on function public.start_room_screen(uuid),public.stop_room_screen(uuid,uuid),public.room_screen_status(uuid,bigint,boolean) from public,anon;
grant execute on function public.start_room_screen(uuid),public.stop_room_screen(uuid,uuid),public.room_screen_status(uuid,bigint,boolean) to authenticated;

-- A room cannot resume its normal source over an active screen-share soundtrack.
-- Capture and source admission stay separate; the paused player instance survives.
create function private.guard_screen_playback() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.state->>'status'='playing' and exists(
    select 1 from private.screen_sessions where room_id=new.id
      and heartbeat_at>statement_timestamp()-interval '30 seconds') then
    raise insufficient_privilege;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_screen_playback() from public,anon,authenticated;
create trigger guard_screen_playback before update of state on public.rooms
for each row execute function private.guard_screen_playback();
