-- Apply after 027. Aggregate app statistics, never verified listening time.
create table private.account_usage (
  user_id uuid primary key references auth.users(id) on delete cascade,
  seconds bigint not null default 0 check(seconds>=0),
  last_seen timestamptz not null default clock_timestamp(),
  genre text not null default '',
  artist text not null default ''
);
revoke all on private.account_usage from public,anon,authenticated;
create function public.my_statistics_access() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  perform private.require_reward_account();
  return jsonb_build_object('statistics',private.reward_enabled('leaderboard'),'appTime',private.reward_enabled('app_time'));
end;
$$;
create function public.record_app_presence() returns void
language plpgsql security definer set search_path='' as $$
declare v_user uuid; v_now timestamptz:=clock_timestamp();
begin
  v_user:=private.require_reward_account();
  if not private.reward_enabled('app_time') then raise insufficient_privilege; end if;
  insert into private.account_usage(user_id,last_seen) values(v_user,v_now)
    on conflict(user_id) do update set
      seconds=private.account_usage.seconds+case
        when v_now-private.account_usage.last_seen between interval '1 second' and interval '45 seconds'
          then floor(extract(epoch from (v_now-private.account_usage.last_seen)))::bigint else 0 end,
      last_seen=greatest(v_now,private.account_usage.last_seen);
end;
$$;
create function public.save_music_preferences(p_genre text,p_artist text) returns void
language plpgsql security definer set search_path='' as $$
declare v_user uuid;
begin
  v_user:=private.require_reward_account();
  if not private.reward_enabled('leaderboard') then raise insufficient_privilege; end if;
  if p_genre is null or p_artist is null or length(btrim(p_genre))>40 or length(btrim(p_artist))>80
    or p_genre~'[[:cntrl:]]' or p_artist~'[[:cntrl:]]' then raise invalid_parameter_value; end if;
  insert into private.account_usage(user_id,genre,artist) values(v_user,btrim(p_genre),btrim(p_artist))
    on conflict(user_id) do update set genre=excluded.genre,artist=excluded.artist;
end;
$$;
create function public.member_statistics(p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  perform private.require_reward_account();
  if not private.reward_enabled('leaderboard') then raise insufficient_privilege; end if;
  if p_offset is null or p_offset<0 or p_offset>100000 then raise invalid_parameter_value; end if;
  return jsonb_build_object('preferences',jsonb_build_object(
      'genre',coalesce((select genre from private.account_usage where user_id=auth.uid()),''),
      'artist',coalesce((select artist from private.account_usage where user_id=auth.uid()),'')),
    'total',(select count(*) from public.account_profiles p
      join auth.users u on u.id=p.id where u.is_anonymous is false),
    'items',coalesce((select jsonb_agg(row_to_json(t)) from (
      select coalesce(nullif(btrim(p.display_name),''),p.username) as "displayName",
        p.id=auth.uid() as self,coalesce(a.seconds,0) as seconds,
        (select count(*) from private.daily_music_events e where e.user_id=p.id and e.kind='listen') as songs,
        coalesce(a.genre,'') as genre,coalesce(a.artist,'') as artist
      from public.account_profiles p join auth.users u on u.id=p.id
      left join private.account_usage a on a.user_id=p.id
      where u.is_anonymous is false order by coalesce(a.seconds,0) desc,p.id
      limit 25 offset p_offset
    ) t),'[]'::jsonb));
end;
$$;
revoke all on function public.my_statistics_access(),public.record_app_presence(),public.save_music_preferences(text,text),public.member_statistics(integer) from public,anon;
grant execute on function public.my_statistics_access(),public.record_app_presence(),public.save_music_preferences(text,text),public.member_statistics(integer) to authenticated;
create or replace function public.admin_feature_access() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_app_admin() then raise insufficient_privilege; end if;
  return (select jsonb_agg(jsonb_build_object('key',key,'locked',locked,'revision',revision,
    'available',key in ('checkin','levels','shop','inventory','app_time','leaderboard')) order by key)
    from private.feature_access);
end;
$$;
