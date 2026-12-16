-- Apply after 035. Read the existing administrator-configured reward curve.
-- No XP grants, wallet changes, or new rewards for music/watch time.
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
          'level',lv.n,
          'progress',jsonb_build_object(
            'xp',coalesce(w.xp,0),
            'levelStartXp',(lv.n-1)::bigint*settings.level_base+(lv.n-1)::bigint*(lv.n-2)*settings.level_step/2,
            'nextLevelXp',case when lv.n=100 then null else
              lv.n::bigint*settings.level_base+lv.n::bigint*(lv.n-1)*settings.level_step/2 end)) as presentation
      from public.account_profiles p join auth.users u on u.id=p.id
      left join private.account_usage a on a.user_id=p.id
      left join private.reward_wallets w on w.user_id=p.id
      cross join private.reward_settings settings
      cross join lateral (select private.reward_level(coalesce(w.xp,0)) as n) lv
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
