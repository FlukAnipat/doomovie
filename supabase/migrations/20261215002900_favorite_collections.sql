-- Apply after 028. User-owned many-to-many bookmark collections, no provider likes.
create table private.favorite_collections (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  name text not null check(length(btrim(name)) between 1 and 40 and name !~ '[[:cntrl:]]'),
  created_at timestamptz not null default clock_timestamp(),
  primary key(user_id,id)
);
create unique index favorite_collection_name_unique on private.favorite_collections(user_id,lower(btrim(name)));
create table private.favorite_collection_videos (
  user_id uuid not null,
  collection_id uuid not null,
  video_id text not null,
  primary key(user_id,collection_id,video_id),
  foreign key(user_id,collection_id) references private.favorite_collections(user_id,id) on delete cascade,
  foreign key(user_id,video_id) references private.video_favorites(user_id,video_id) on delete cascade
);
revoke all on private.favorite_collections,private.favorite_collection_videos from public,anon,authenticated;
create or replace function public.my_video_favorites() returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_user uuid:=private.require_reward_account();
begin
  return jsonb_build_object(
    'items',(select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'videoId',video_id,'title',title,'channel',channel,'duration',duration,'views',views))
      order by created_at desc,video_id),'[]'::jsonb) from private.video_favorites where user_id=v_user),
    'collections',(select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name)
      order by created_at,id),'[]'::jsonb) from private.favorite_collections where user_id=v_user),
    'members',(select coalesce(jsonb_agg(jsonb_build_object('collectionId',collection_id,'videoId',video_id)
      order by collection_id,video_id),'[]'::jsonb) from private.favorite_collection_videos where user_id=v_user));
end;
$$;
create function public.create_favorite_collection(p_name text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_user uuid:=private.require_reward_account();
begin
  if p_name is null or length(btrim(p_name)) not between 1 and 40 or p_name~'[[:cntrl:]]' then raise invalid_parameter_value; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user::text,22));
  if exists(select 1 from private.favorite_collections where user_id=v_user and lower(btrim(name))=lower(btrim(p_name))) then
    return public.my_video_favorites();
  end if;
  if (select count(*) from private.favorite_collections where user_id=v_user)>=20
    then raise exception using errcode='54000',message='Collection limit reached'; end if;
  insert into private.favorite_collections(user_id,name) values(v_user,btrim(p_name));
  return public.my_video_favorites();
end;
$$;
create function public.set_favorite_collection_video(p_collection_id uuid,p_video_id text,p_title text,p_channel text,
  p_selected boolean,p_duration text default null,p_views text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_user uuid:=private.require_reward_account();
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user::text,22));
  if not exists(select 1 from private.favorite_collections where user_id=v_user and id=p_collection_id) then raise insufficient_privilege; end if;
  if p_selected is null or p_video_id is null or p_video_id !~ '^[A-Za-z0-9_-]{11}$' then raise invalid_parameter_value; end if;
  if p_selected then
    perform public.set_video_favorite(p_video_id,p_title,p_channel,true,p_duration,p_views);
    insert into private.favorite_collection_videos values(v_user,p_collection_id,p_video_id) on conflict do nothing;
  else
    delete from private.favorite_collection_videos where user_id=v_user and collection_id=p_collection_id and video_id=p_video_id;
  end if;
  return public.my_video_favorites();
end;
$$;
revoke all on function public.create_favorite_collection(text),public.set_favorite_collection_video(uuid,text,text,text,boolean,text,text) from public,anon;
grant execute on function public.create_favorite_collection(text),public.set_favorite_collection_video(uuid,text,text,text,boolean,text,text) to authenticated;
