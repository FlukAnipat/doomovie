-- Apply after 024. Management permissions do not bypass member-facing locks.
-- Owners/admins can unlock via Admin, but locked runtime tools stay unavailable.
create or replace function private.source_is_enabled(p_key text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from private.source_access where key=p_key and not locked);
$$;
create or replace function private.reward_enabled(p_key text) returns boolean
language sql stable security definer set search_path='' as $$
  select exists(select 1 from private.feature_access where key=p_key and not locked);
$$;
revoke all on function private.source_is_enabled(text),private.reward_enabled(text) from public,anon,authenticated;
create or replace function public.allow_youtube_room_search(p_room_id uuid) returns text
language plpgsql security definer set search_path='' as $$
begin
  if not private.is_room_member(p_room_id) or not exists(select 1 from auth.users where id=auth.uid() and is_anonymous is false)
    then raise insufficient_privilege; end if;
  if not private.source_is_enabled('youtube') or not (select youtube_search from private.app_settings) then return 'disabled'; end if;
  return private.youtube_search_before_controls(p_room_id);
end;
$$;
create or replace function public.allow_omdb_room_search(p_room_id uuid) returns text
language plpgsql security definer set search_path='' as $$
begin
  if not private.is_room_member(p_room_id) or not exists(select 1 from auth.users where id=auth.uid() and is_anonymous is false)
    then raise insufficient_privilege; end if;
  if not private.source_is_enabled('movies') or not (select movie_search from private.app_settings) then return 'disabled'; end if;
  return private.movie_search_before_controls(p_room_id);
end;
$$;
