-- Review/apply after 015. Controls admission only, never existing playback.
create table private.source_access (
  key text primary key check(key in ('youtube','netflix','links','uploads','movies')),
  locked boolean not null,
  revision integer not null default 0
);
insert into private.source_access(key,locked) values
('youtube',false),('netflix',true),('links',false),('uploads',true),('movies',false);
revoke all on private.source_access from public,anon,authenticated;

create function private.source_is_enabled(p_key text) returns boolean
language sql stable security definer set search_path='' as $$
  select private.is_app_admin() or exists(
    select 1 from private.source_access where key=p_key and not locked);
$$;
revoke all on function private.source_is_enabled(text) from public,anon,authenticated;

create function public.admin_source_access() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_app_admin() then raise insufficient_privilege; end if;
  return (select jsonb_agg(jsonb_build_object('key',key,'locked',locked,'revision',revision,
    'available',key in ('youtube','links','movies')) order by key) from private.source_access);
end;
$$;
create function public.save_admin_source_access(p_key text,p_revision integer,p_locked boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if not private.is_app_admin() then raise insufficient_privilege; end if;
  if p_key is null or p_revision is null or p_locked is null then raise invalid_parameter_value; end if;
  update private.source_access set locked=p_locked,revision=revision+1 where key=p_key and revision=p_revision;
  if not found then raise exception using errcode='40001',message='Source policy changed'; end if;
  return public.admin_source_access();
end;
$$;
revoke all on function public.admin_source_access(),public.save_admin_source_access(text,integer,boolean) from public,anon;
grant execute on function public.admin_source_access(),public.save_admin_source_access(text,integer,boolean) to authenticated;

create or replace function public.set_room_source(p_room_id uuid,p_expected_rev bigint,p_source jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_key text;
begin
  -- Authorization still runs independently in commit_room_state.
  v_key:=case p_source->>'provider' when 'youtube' then 'youtube'
    when 'html5' then 'links' when 'external' then 'netflix' else null end;
  if v_key is not null and not private.source_is_enabled(v_key) then raise insufficient_privilege; end if;
  return private.commit_room_state(p_room_id,p_expected_rev,'paused',0,p_source,true);
end;
$$;
-- Queue advance/removal and already-playing songs remain unaffected by a lock.
alter function public.enqueue_room_youtube(uuid,uuid,text,text,double precision) set schema private;
alter function private.enqueue_room_youtube(uuid,uuid,text,text,double precision) rename to enqueue_before_source_controls;
revoke all on function private.enqueue_before_source_controls(uuid,uuid,text,text,double precision) from public,anon,authenticated;
create function public.enqueue_room_youtube(p_room_id uuid,p_request_id uuid,p_video_id text,
  p_title text,p_start_at double precision default 0) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if not private.source_is_enabled('youtube') then raise insufficient_privilege; end if;
  return private.enqueue_before_source_controls(p_room_id,p_request_id,p_video_id,p_title,p_start_at);
end;
$$;
revoke all on function public.enqueue_room_youtube(uuid,uuid,text,text,double precision) from public,anon;
grant execute on function public.enqueue_room_youtube(uuid,uuid,text,text,double precision) to authenticated;

create or replace function public.allow_youtube_room_search(p_room_id uuid) returns text
language plpgsql security definer set search_path='' as $$
begin
  if not private.is_room_member(p_room_id) or not exists(select 1 from auth.users where id=auth.uid() and is_anonymous is false)
    then raise insufficient_privilege; end if;
  if not private.source_is_enabled('youtube') or
    (not (select youtube_search from private.app_settings) and not private.is_app_admin()) then return 'disabled'; end if;
  return private.youtube_search_before_controls(p_room_id);
end;
$$;
create or replace function public.allow_omdb_room_search(p_room_id uuid) returns text
language plpgsql security definer set search_path='' as $$
begin
  if not private.is_room_member(p_room_id) or not exists(select 1 from auth.users where id=auth.uid() and is_anonymous is false)
    then raise insufficient_privilege; end if;
  if not private.source_is_enabled('movies') or
    (not (select movie_search from private.app_settings) and not private.is_app_admin()) then return 'disabled'; end if;
  return private.movie_search_before_controls(p_room_id);
end;
$$;
