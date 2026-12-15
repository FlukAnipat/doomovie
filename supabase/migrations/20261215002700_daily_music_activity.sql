-- Apply after 026. Private participation statistics only: no viewing incentives.
create table private.daily_music_events (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  kind text not null check(kind in ('listen','enqueue')),
  video_id text not null check(video_id ~ '^[A-Za-z0-9_-]{11}$'),
  primary key(user_id,day,kind,video_id)
);
create table private.daily_music_sessions (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  track_id uuid not null,
  started_at timestamptz not null default clock_timestamp()
);
revoke all on private.daily_music_events,private.daily_music_sessions from public,anon,authenticated;

create function private.track_daily_music_session() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into private.daily_music_sessions(room_id,track_id) values(new.room_id,new.id)
  on conflict(room_id) do update set track_id=excluded.track_id,started_at=clock_timestamp()
    where private.daily_music_sessions.track_id<>excluded.track_id;
  return null;
end;
$$;
revoke all on function private.track_daily_music_session() from public,anon,authenticated;
create trigger track_daily_music_session after insert or update on private.room_queue_current
for each row execute function private.track_daily_music_session();

-- Preserve source locks, membership checks, idempotency and normal FIFO semantics.
create or replace function public.enqueue_room_youtube(p_room_id uuid,p_request_id uuid,p_video_id text,
  p_title text,p_start_at double precision default 0) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_result jsonb;
begin
  if not private.source_is_enabled('youtube') then raise insufficient_privilege; end if;
  v_result:=private.enqueue_before_source_controls(p_room_id,p_request_id,p_video_id,p_title,p_start_at);
  if (v_result->>'applied')::boolean then
    insert into private.daily_music_events values(auth.uid(),(clock_timestamp() at time zone 'Asia/Bangkok')::date,'enqueue',p_video_id)
      on conflict do nothing;
  end if;
  return v_result;
end;
$$;
alter function public.advance_room_queue(uuid,bigint,boolean,double precision) set schema private;
alter function private.advance_room_queue(uuid,bigint,boolean,double precision) rename to advance_before_daily_music;
revoke all on function private.advance_before_daily_music(uuid,bigint,boolean,double precision) from public,anon,authenticated;
create function public.advance_room_queue(p_room_id uuid,p_expected_rev bigint,p_finished boolean default false,
  p_position double precision default 0) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_result jsonb; v_ref text; v_start timestamptz; v_members uuid[];
begin
  -- Match the FIFO transaction's room lock before reading the outgoing track.
  perform 1 from public.rooms where id=p_room_id for update;
  select c.source_ref,s.started_at into v_ref,v_start from private.room_queue_current c
    join private.daily_music_sessions s on s.room_id=c.room_id and s.track_id=c.id
    where c.room_id=p_room_id;
  select array_agg(m.user_id) into v_members from public.room_members m join auth.users u on u.id=m.user_id
    where m.room_id=p_room_id and m.left_at is null and u.is_anonymous is false
      and m.joined_at<=v_start;
  v_result:=private.advance_before_daily_music(p_room_id,p_expected_rev,p_finished,p_position);
  -- A real host completion, not Skip, a stale replay or a short join. This records
  -- room participation, not proof of audible playback or verified watch duration.
  if p_finished and (v_result->>'applied')::boolean and v_ref is not null
    and v_start<=clock_timestamp()-interval '60 seconds' then
    insert into private.daily_music_events(user_id,day,kind,video_id)
      select id,(clock_timestamp() at time zone 'Asia/Bangkok')::date,'listen',v_ref
      from unnest(v_members) id on conflict do nothing;
  end if;
  return v_result;
end;
$$;
revoke all on function public.advance_room_queue(uuid,bigint,boolean,double precision) from public,anon;
grant execute on function public.advance_room_queue(uuid,bigint,boolean,double precision) to authenticated;

create function public.my_daily_music_activity() returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_user uuid; v_day date; v_target integer;
begin
  v_user:=private.require_reward_account();
  if not private.reward_enabled('checkin') then raise insufficient_privilege; end if;
  v_day:=(clock_timestamp() at time zone 'Asia/Bangkok')::date;
  -- Daily deterministic draw: reloads/devices cannot reroll their target.
  v_target:=2+(get_byte(sha256(convert_to(v_user::text||':'||v_day::text,'UTF8')),0)%4);
  return jsonb_build_object('day',v_day,'listenTarget',3,'enqueueTarget',v_target,
    'listened',(select count(*) from private.daily_music_events where user_id=v_user and day=v_day and kind='listen'),
    'enqueued',(select count(*) from private.daily_music_events where user_id=v_user and day=v_day and kind='enqueue'));
end;
$$;
revoke all on function public.my_daily_music_activity() from public,anon;
grant execute on function public.my_daily_music_activity() to authenticated;
