-- Apply after 021. Private bookmarks, not YouTube likes, and no reward grants.
create table private.video_favorites (
  user_id uuid not null references auth.users(id) on delete cascade,
  video_id text not null check(video_id ~ '^[A-Za-z0-9_-]{11}$'),
  title text not null check(length(btrim(title)) between 1 and 300),
  channel text not null default '' check(length(channel)<=200),
  duration text check(length(duration)<=40),
  views text check(views ~ '^[0-9]{1,30}$'),
  created_at timestamptz not null default clock_timestamp(),
  primary key(user_id,video_id)
);
revoke all on private.video_favorites from public,anon,authenticated;
create function public.my_video_favorites() returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_user uuid:=private.require_reward_account();
begin
  return jsonb_build_object('items',(select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'videoId',video_id,'title',title,'channel',channel,'duration',duration,'views',views))
    order by created_at desc,video_id),'[]'::jsonb) from private.video_favorites where user_id=v_user));
end;
$$;
create function public.set_video_favorite(p_video_id text,p_title text,p_channel text,p_favorite boolean,
  p_duration text default null,p_views text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_user uuid:=private.require_reward_account();
begin
  if p_video_id is null or p_video_id !~ '^[A-Za-z0-9_-]{11}$' or p_favorite is null
    or p_title is null or length(btrim(p_title)) not between 1 and 300
    or p_channel is null or length(p_channel)>200
    or length(p_duration)>40 or (p_views is not null and p_views !~ '^[0-9]{1,30}$')
    then raise invalid_parameter_value; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user::text,22));
  if p_favorite then
    if not exists(select 1 from private.video_favorites where user_id=v_user and video_id=p_video_id)
      and (select count(*) from private.video_favorites where user_id=v_user)>=200
      then raise exception using errcode='54000',message='Favorite limit reached'; end if;
    insert into private.video_favorites(user_id,video_id,title,channel,duration,views)
      values(v_user,p_video_id,btrim(p_title),p_channel,p_duration,p_views)
    on conflict(user_id,video_id) do update set title=excluded.title,channel=excluded.channel,
      duration=excluded.duration,views=excluded.views;
  else
    delete from private.video_favorites where user_id=v_user and video_id=p_video_id;
  end if;
  return public.my_video_favorites();
end;
$$;
revoke all on function public.my_video_favorites(),public.set_video_favorite(text,text,text,boolean,text,text) from public,anon;
grant execute on function public.my_video_favorites(),public.set_video_favorite(text,text,text,boolean,text,text) to authenticated;
