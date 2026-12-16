-- Apply after 033. Aggregate completed-room activities, never verified listening.
create table private.account_music_titles (
  user_id uuid not null references auth.users(id) on delete cascade,
  video_id text not null check(video_id ~ '^[A-Za-z0-9_-]{11}$'),
  title text not null check(length(title) between 1 and 300),
  primary key(user_id,video_id)
);
revoke all on private.account_music_titles from public,anon,authenticated;
create index daily_music_user_kind_video on private.daily_music_events(user_id,kind,video_id);

-- Preserve 027's room lock, eligibility, FIFO authorization and per-day dedup.
create or replace function public.advance_room_queue(p_room_id uuid,p_expected_rev bigint,p_finished boolean default false,
  p_position double precision default 0) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_result jsonb; v_ref text; v_title text; v_start timestamptz; v_members uuid[];
begin
  perform 1 from public.rooms where id=p_room_id for update;
  select c.source_ref,s.started_at,nullif(btrim(r.state#>>'{source,title}'),'')
    into v_ref,v_start,v_title from private.room_queue_current c
    join private.daily_music_sessions s on s.room_id=c.room_id and s.track_id=c.id
    join public.rooms r on r.id=c.room_id where c.room_id=p_room_id;
  select array_agg(m.user_id) into v_members from public.room_members m join auth.users u on u.id=m.user_id
    where m.room_id=p_room_id and m.left_at is null and u.is_anonymous is false
      and m.joined_at<=v_start;
  v_result:=private.advance_before_daily_music(p_room_id,p_expected_rev,p_finished,p_position);
  if p_finished and (v_result->>'applied')::boolean and v_ref is not null
    and v_start<=clock_timestamp()-interval '60 seconds' then
    insert into private.daily_music_events(user_id,day,kind,video_id)
      select id,(clock_timestamp() at time zone 'Asia/Bangkok')::date,'listen',v_ref
      from unnest(v_members) id on conflict do nothing;
    if v_title is not null then
      insert into private.account_music_titles(user_id,video_id,title)
        select id,v_ref,left(v_title,300) from unnest(v_members) id
        on conflict(user_id,video_id) do update set title=excluded.title;
    end if;
  end if;
  return v_result;
end;
$$;

create or replace function public.member_statistics(p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  perform private.require_reward_account();
  if not private.reward_enabled('leaderboard') then raise insufficient_privilege; end if;
  if p_offset is null or p_offset<0 or p_offset>100000 then raise invalid_parameter_value; end if;
  return jsonb_build_object('preferences',jsonb_build_object(
      'genre',coalesce((select genre from private.account_usage where user_id=auth.uid()),''),
      'artist',coalesce((select artist from private.account_usage where user_id=auth.uid()),'')),
    'total',(select count(*) from public.account_profiles p join auth.users u on u.id=p.id where u.is_anonymous is false),
    'items',coalesce((select jsonb_agg(row_to_json(t)) from (
      select coalesce(nullif(btrim(p.display_name),''),p.username) as "displayName",
        p.id=auth.uid() as self,coalesce(a.seconds,0) as seconds,
        (select count(*) from private.daily_music_events e where e.user_id=p.id and e.kind='listen') as songs,
        coalesce(a.genre,'') as genre,coalesce(a.artist,'') as artist,
        case when top.video_id is null then null else jsonb_build_object(
          'videoId',top.video_id,'days',top.days,
          'title',coalesce(titles.title,nullif(f.title,''))) end as "topSong"
      from public.account_profiles p join auth.users u on u.id=p.id
      left join private.account_usage a on a.user_id=p.id
      left join lateral (
        select e.video_id,count(*) as days from private.daily_music_events e
        where e.user_id=p.id and e.kind='listen' group by e.video_id
        order by count(*) desc,e.video_id limit 1
      ) top on true
      left join private.account_music_titles titles on titles.user_id=p.id and titles.video_id=top.video_id
      left join private.video_favorites f on f.user_id=p.id and f.video_id=top.video_id
      where u.is_anonymous is false order by coalesce(a.seconds,0) desc,p.id
      limit 25 offset p_offset
    ) t),'[]'::jsonb));
end;
$$;
revoke all on function public.member_statistics(integer),public.advance_room_queue(uuid,bigint,boolean,double precision) from public,anon;
grant execute on function public.member_statistics(integer),public.advance_room_queue(uuid,bigint,boolean,double precision) to authenticated;
