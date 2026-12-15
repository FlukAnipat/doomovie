-- Review/apply after 018. Explicit browser capture, no source-site fetching.
alter table private.source_access drop constraint source_access_key_check;
alter table private.source_access add constraint source_access_key_check
  check(key in ('youtube','netflix','links','uploads','movies','screen'));
insert into private.source_access(key,locked) values('screen',false);
create or replace function public.admin_source_access() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_app_admin() then raise insufficient_privilege; end if;
  return (select jsonb_agg(jsonb_build_object('key',key,'locked',locked,'revision',revision,
    'available',key in ('youtube','links','movies','screen')) order by key) from private.source_access);
end;
$$;
create table private.screen_sessions (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  heartbeat_at timestamptz not null default clock_timestamp()
);
create table private.screen_signals (
  id bigint generated always as identity primary key,
  room_id uuid not null references public.rooms(id) on delete cascade,
  session_id uuid not null,
  sender uuid not null references auth.users(id) on delete cascade,
  recipient uuid not null references auth.users(id) on delete cascade,
  kind text not null check(kind in ('ready','offer','answer','ice')),
  payload jsonb not null check(octet_length(payload::text)<=65536),
  created_at timestamptz not null default clock_timestamp()
);
create index screen_signals_recipient on private.screen_signals(room_id,session_id,recipient,id);
revoke all on private.screen_sessions,private.screen_signals from public,anon,authenticated;
create function public.start_room_screen(p_room_id uuid) returns uuid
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
  -- Pause canonical room playback to avoid overlapping audio; never resume it automatically.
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
create function public.stop_room_screen(p_room_id uuid,p_session_id uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  perform private.require_reward_account();
  if not private.is_room_member(p_room_id) then raise insufficient_privilege; end if;
  delete from private.screen_sessions where room_id=p_room_id and id=p_session_id and owner_id=auth.uid();
  if found then delete from private.screen_signals where room_id=p_room_id and session_id=p_session_id; return true; end if;
  return false;
end;
$$;
create function public.room_screen_status(p_room_id uuid,p_after bigint default 0) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_session private.screen_sessions;
begin
  perform private.require_reward_account();
  if not private.is_room_member(p_room_id) then raise insufficient_privilege; end if;
  if not private.source_is_enabled('screen') then return jsonb_build_object('allowed',false,'session',null,'signals','[]'::jsonb); end if;
  select * into v_session from private.screen_sessions where room_id=p_room_id
    and heartbeat_at>statement_timestamp()-interval '30 seconds';
  if not found then return jsonb_build_object('allowed',true,'session',null,'members','[]'::jsonb,'signals','[]'::jsonb); end if;
  if v_session.owner_id=auth.uid() then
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
create function public.send_room_screen_signal(p_room_id uuid,p_session_id uuid,p_recipient uuid,p_kind text,p_payload jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare v_session private.screen_sessions;
begin
  perform private.require_reward_account();
  if not private.is_room_member(p_room_id) then raise insufficient_privilege; end if;
  if not private.source_is_enabled('screen') then raise insufficient_privilege; end if;
  select * into v_session from private.screen_sessions where room_id=p_room_id and id=p_session_id
    and heartbeat_at>statement_timestamp()-interval '30 seconds' for share;
  if not found or p_recipient is null or p_recipient=auth.uid() or not exists(
    select 1 from public.room_members m join public.rooms r on r.id=m.room_id
    where m.room_id=p_room_id and m.user_id=p_recipient and m.left_at is null
      and (m.user_id=r.host_id or m.last_seen_at>statement_timestamp()-interval '2 minutes')) then raise insufficient_privilege; end if;
  if p_kind is null or p_payload is null or jsonb_typeof(p_payload)<>'object' or octet_length(p_payload::text)>65536
    or p_kind not in ('ready','offer','answer','ice') then raise invalid_parameter_value; end if;
  if (auth.uid()<>v_session.owner_id and (p_recipient<>v_session.owner_id or p_kind='offer'))
    or (auth.uid()=v_session.owner_id and p_kind in ('ready','answer')) then raise insufficient_privilege; end if;
  delete from private.screen_signals where created_at<statement_timestamp()-interval '5 minutes';
  if (select count(*) from private.screen_signals where room_id=p_room_id and sender=auth.uid()
    and created_at>statement_timestamp()-interval '1 minute')>=500 then raise insufficient_privilege; end if;
  insert into private.screen_signals(room_id,session_id,sender,recipient,kind,payload)
    values(p_room_id,p_session_id,auth.uid(),p_recipient,p_kind,p_payload);
  return true;
end;
$$;
revoke all on function public.start_room_screen(uuid),public.stop_room_screen(uuid,uuid),
  public.room_screen_status(uuid,bigint),public.send_room_screen_signal(uuid,uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.start_room_screen(uuid),public.stop_room_screen(uuid,uuid),
  public.room_screen_status(uuid,bigint),public.send_room_screen_signal(uuid,uuid,uuid,text,jsonb) to authenticated;
