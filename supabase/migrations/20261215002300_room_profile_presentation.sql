-- Apply after 022. Share only presentation for people in this authorized room.
create function public.room_account_profiles(p_room_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  perform private.require_reward_account();
  if not private.is_room_member(p_room_id) then raise insufficient_privilege; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('userId',p.id,
    'displayName',coalesce(nullif(btrim(p.display_name),''),p.username),
    'avatarPath',p.avatar_path,'color',c.style,'frame',f.style,'effect',e.style) order by p.id),'[]'::jsonb)
    from public.account_profiles p join auth.users u on u.id=p.id
    left join private.reward_wallets w on w.user_id=p.id
    left join private.cosmetic_items c on c.code=w.color and c.kind='color'
    left join private.cosmetic_items f on f.code=w.frame and f.kind='frame'
    left join private.cosmetic_items e on e.code=w.effect and e.kind='effect'
    where u.is_anonymous is false and p.id in (
      select user_id from public.room_members where room_id=p_room_id and left_at is null
      union select added_by from private.room_queue_items where room_id=p_room_id
      union select added_by from private.room_queue_current where room_id=p_room_id));
end;
$$;
revoke all on function public.room_account_profiles(uuid) from public,anon;
grant execute on function public.room_account_profiles(uuid) to authenticated;

create function private.may_read_room_avatar(p_name text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from auth.users where id=auth.uid() and is_anonymous is false)
    and exists(select 1 from public.account_profiles p
    where p.avatar_path=p_name and exists (
      select 1 from (
        select room_id from public.room_members where user_id=p.id and left_at is null
        union select room_id from private.room_queue_items where added_by=p.id
        union select room_id from private.room_queue_current where added_by=p.id
      ) r where private.is_room_member(r.room_id)));
$$;
revoke all on function private.may_read_room_avatar(text) from public,anon;
grant execute on function private.may_read_room_avatar(text) to authenticated;
create policy "room peers read requested profile avatar" on storage.objects for select to authenticated
  using(bucket_id='avatars' and private.may_read_room_avatar(name));
create index account_profile_avatar_idx on public.account_profiles(avatar_path) where avatar_path is not null;
create index queue_items_profile_idx on private.room_queue_items(added_by,room_id) where added_by is not null;
