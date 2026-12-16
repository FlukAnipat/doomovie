-- Apply after 034. Share only display presentation with authorized statistics readers.
-- The avatar bucket stays private; no public URLs, email, wallet balance or role.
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
          'title',coalesce(titles.title,nullif(f.title,''))) end as "topSong",
        jsonb_build_object(
          'avatarPath',case when p.avatar_path=p.id::text||'/avatar.webp' then p.avatar_path else null end,
          'color',color.style,'frame',frame.style,'effect',effect.style,
          'level',private.reward_level(coalesce(w.xp,0))) as presentation
      from public.account_profiles p join auth.users u on u.id=p.id
      left join private.account_usage a on a.user_id=p.id
      left join private.reward_wallets w on w.user_id=p.id
      left join private.cosmetic_items color on color.code=w.color and color.kind='color'
        and exists(select 1 from private.cosmetic_inventory i where i.user_id=p.id and i.item_code=color.code)
      left join private.cosmetic_items frame on frame.code=w.frame and frame.kind='frame'
        and exists(select 1 from private.cosmetic_inventory i where i.user_id=p.id and i.item_code=frame.code)
      left join private.cosmetic_items effect on effect.code=w.effect and effect.kind='effect'
        and exists(select 1 from private.cosmetic_inventory i where i.user_id=p.id and i.item_code=effect.code)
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
revoke all on function public.member_statistics(integer) from public,anon;
grant execute on function public.member_statistics(integer) to authenticated;

create function private.may_read_statistics_avatar(p_name text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from auth.users where id=auth.uid() and is_anonymous is false)
    and private.reward_enabled('leaderboard')
    and exists(select 1 from public.account_profiles p join auth.users u on u.id=p.id
      where u.is_anonymous is false and p.avatar_path=p_name and p_name=p.id::text||'/avatar.webp');
$$;
revoke all on function private.may_read_statistics_avatar(text) from public,anon;
grant execute on function private.may_read_statistics_avatar(text) to authenticated;
create policy "statistics readers read member profile avatars" on storage.objects for select to authenticated
  using(bucket_id='avatars' and private.may_read_statistics_avatar(name));
