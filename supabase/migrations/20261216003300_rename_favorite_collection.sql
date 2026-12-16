-- Apply after 032. Rename in place: IDs and song memberships never change.
create function public.rename_favorite_collection(
  p_collection_id uuid,p_name text,p_expected_name text
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_user uuid:=private.require_reward_account(); v_name text;
begin
  if p_name is null or length(btrim(p_name)) not between 1 and 40
    or p_name~'[[:cntrl:]]' or p_expected_name is null then
    raise invalid_parameter_value;
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user::text,22));
  select name into v_name from private.favorite_collections
    where user_id=v_user and id=p_collection_id for update;
  if not found then raise insufficient_privilege; end if;
  if v_name<>p_expected_name then
    raise exception using errcode='40001',message='Collection name changed; reload before renaming';
  end if;
  -- The existing case-insensitive per-owner unique index rejects duplicates,
  -- including concurrent create/rename requests.
  update private.favorite_collections set name=btrim(p_name)
    where user_id=v_user and id=p_collection_id;
  return public.my_video_favorites();
end;
$$;
revoke all on function public.rename_favorite_collection(uuid,text,text) from public,anon;
grant execute on function public.rename_favorite_collection(uuid,text,text) to authenticated;
