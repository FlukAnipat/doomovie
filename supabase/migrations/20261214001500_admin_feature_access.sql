-- Review/apply after 014. Member locks never grant access to private rooms.
-- Administrators can test implemented features while member access is locked.
create table private.feature_access (
  key text primary key check (key in ('checkin','app_time','levels','shop','inventory','leaderboard')),
  locked boolean not null default true,
  revision integer not null default 0
);
insert into private.feature_access(key)
values ('checkin'),('app_time'),('levels'),('shop'),('inventory'),('leaderboard');
revoke all on private.feature_access from public,anon,authenticated;

create function public.admin_feature_access() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_app_admin() then raise insufficient_privilege; end if;
  return (select jsonb_agg(jsonb_build_object('key',key,'locked',locked,
    'revision',revision,'available',false) order by key) from private.feature_access);
end;
$$;
create function public.save_admin_feature_access(p_key text,p_revision integer,p_locked boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_app_admin() then raise insufficient_privilege; end if;
  if p_key is null or p_revision is null or p_locked is null then raise invalid_parameter_value; end if;
  update private.feature_access set locked=p_locked,revision=revision+1
    where key=p_key and revision=p_revision;
  if not found then raise exception using errcode='40001',message='Feature changed'; end if;
  -- Saving an unlocked policy does not manufacture an unimplemented service.
  return public.admin_feature_access();
end;
$$;
revoke all on function public.admin_feature_access(),public.save_admin_feature_access(text,integer,boolean) from public,anon;
grant execute on function public.admin_feature_access(),public.save_admin_feature_access(text,integer,boolean) to authenticated;

create or replace function public.allow_youtube_room_search(p_room_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_room_member(p_room_id) or not exists(select 1 from auth.users where id=auth.uid() and is_anonymous is false)
    then raise insufficient_privilege; end if;
  if not (select youtube_search from private.app_settings) and not private.is_app_admin() then return 'disabled'; end if;
  return private.youtube_search_before_controls(p_room_id);
end;
$$;
create or replace function public.allow_omdb_room_search(p_room_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_room_member(p_room_id) or not exists(select 1 from auth.users where id=auth.uid() and is_anonymous is false)
    then raise insufficient_privilege; end if;
  if not (select movie_search from private.app_settings) and not private.is_app_admin() then return 'disabled'; end if;
  return private.movie_search_before_controls(p_room_id);
end;
$$;
create or replace function private.can_upload_avatar(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_name = auth.uid()::text || '/avatar.webp'
    and ((select avatar_upload from private.app_settings) or private.is_app_admin())
    and exists (select 1 from auth.users where id=auth.uid() and is_anonymous is false);
$$;
create or replace function public.my_profile() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from auth.users where id=auth.uid() and is_anonymous is false)
    then raise insufficient_privilege; end if;
  return (select jsonb_build_object('username',p.username,
    'displayName',coalesce(p.display_name,p.username),'avatarPath',p.avatar_path,
    'role',p.role,'avatarUpload',(s.avatar_upload or private.is_app_admin()),'announcement',s.announcement)
    from public.account_profiles p cross join private.app_settings s where p.id=auth.uid());
end;
$$;
create or replace function public.save_my_profile(p_display_name text,p_avatar_path text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not exists(select 1 from auth.users where id=auth.uid() and is_anonymous is false)
    then raise insufficient_privilege; end if;
  if p_display_name is null or length(btrim(p_display_name)) not between 1 and 40
    or p_display_name ~ '[[:cntrl:]]' then raise invalid_parameter_value; end if;
  if p_avatar_path is not null and p_avatar_path<>auth.uid()::text||'/avatar.webp'
    then raise invalid_parameter_value; end if;
  if p_avatar_path is distinct from (select avatar_path from public.account_profiles where id=auth.uid())
    and p_avatar_path is not null and not (select avatar_upload from private.app_settings)
    and not private.is_app_admin() then raise insufficient_privilege; end if;
  if p_avatar_path is not null and not exists(
    select 1 from storage.objects where bucket_id='avatars' and name=p_avatar_path)
    then raise invalid_parameter_value; end if;
  update public.account_profiles set display_name=btrim(p_display_name),avatar_path=p_avatar_path where id=auth.uid();
  return public.my_profile();
end;
$$;
