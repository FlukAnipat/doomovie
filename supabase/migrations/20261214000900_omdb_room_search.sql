-- Review/run once AFTER 008. Metadata-only access, not playback permissions.
create table private.omdb_search_limits (
  bucket text primary key,
  window_at timestamptz not null,
  hits integer not null
);
revoke all on private.omdb_search_limits from public, anon, authenticated;
create function public.allow_omdb_room_search(p_room_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare v_user uuid := auth.uid(); v_hits integer;
  v_day text := to_char(statement_timestamp() at time zone 'UTC', 'YYYY-MM-DD');
begin
  if v_user is null or not private.is_room_member(p_room_id)
    or not exists (select 1 from auth.users where id = v_user and is_anonymous is false) then
    raise exception using errcode = '42501', message = 'Registered room member required';
  end if;
  delete from private.omdb_search_limits where window_at < statement_timestamp() - interval '3 days';
  insert into private.omdb_search_limits values ('user:' || v_user::text, statement_timestamp(), 1)
  on conflict (bucket) do update set
    window_at = case when private.omdb_search_limits.window_at <= statement_timestamp() - interval '1 minute'
      then statement_timestamp() else private.omdb_search_limits.window_at end,
    hits = case when private.omdb_search_limits.window_at <= statement_timestamp() - interval '1 minute'
      then 1 else least(private.omdb_search_limits.hits + 1, 100000) end returning hits into v_hits;
  if v_hits > 20 then return 'rate'; end if;
  insert into private.omdb_search_limits values ('day:' || v_day, statement_timestamp(), 1)
  on conflict (bucket) do update set hits = least(private.omdb_search_limits.hits + 1, 100000) returning hits into v_hits;
  if v_hits > 900 then return 'budget'; end if;
  return 'ok';
end;
$$;
revoke all on function public.allow_omdb_room_search(uuid) from public, anon, authenticated;
grant execute on function public.allow_omdb_room_search(uuid) to authenticated;
