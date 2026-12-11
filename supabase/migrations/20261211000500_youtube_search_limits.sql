-- Optional YouTube Data API search only. Review/run once after 004.
-- Never required for paste-link playback; no source/player schema changes.
create table private.youtube_search_limits (
  bucket text primary key,
  window_at timestamptz not null,
  hits integer not null
);
revoke all on private.youtube_search_limits from public, anon, authenticated;
create function public.allow_youtube_room_search(p_room_id uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_hits integer;
  v_day text := to_char(statement_timestamp() at time zone 'America/Los_Angeles', 'YYYY-MM-DD');
begin
  if v_user is null or not exists (select 1 from auth.users where id = v_user and is_anonymous is false)
    or not private.can_control_room(p_room_id) then
    raise exception using errcode = '42501', message = 'Room controller required';
  end if;
  delete from private.youtube_search_limits where window_at < statement_timestamp() - interval '3 days';
  insert into private.youtube_search_limits(bucket, window_at, hits)
  values ('user:' || v_user::text, statement_timestamp(), 1)
  on conflict (bucket) do update set
    window_at = case when private.youtube_search_limits.window_at <= statement_timestamp() - interval '1 minute'
      then statement_timestamp() else private.youtube_search_limits.window_at end,
    hits = case when private.youtube_search_limits.window_at <= statement_timestamp() - interval '1 minute'
      then 1 else least(private.youtube_search_limits.hits + 1, 100000) end
  returning hits into v_hits;
  if v_hits > 20 then return 'rate'; end if;
  insert into private.youtube_search_limits(bucket, window_at, hits)
  values ('day:' || v_day, statement_timestamp(), 1)
  on conflict (bucket) do update set hits = least(private.youtube_search_limits.hits + 1, 100000)
  returning hits into v_hits;
  -- Conservative app request budget, INCLUDING cache hits, not a measurement of
  -- Google's billable units. Review this cap against the actual project's quota.
  if v_hits > 80 then return 'budget'; end if;
  return 'ok';
end;
$$;
revoke all on function public.allow_youtube_room_search(uuid) from public, anon, authenticated;
grant execute on function public.allow_youtube_room_search(uuid) to authenticated;
