-- Review/apply after 013. No password/email/chat data is exposed by this console.
alter table private.app_settings
  add column youtube_search boolean not null default true,
  add column movie_search boolean not null default true;

create or replace function public.admin_settings() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_app_admin() then raise insufficient_privilege; end if;
  return (select jsonb_build_object('revision',revision,'avatarUpload',avatar_upload,
    'announcement',announcement,'youtubeSearch',youtube_search,'movieSearch',movie_search)
    from private.app_settings);
end;
$$;
create function public.save_app_management(p_revision integer,p_avatar_upload boolean,
  p_announcement text,p_youtube_search boolean,p_movie_search boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_app_admin() then raise insufficient_privilege; end if;
  if p_avatar_upload is null or p_youtube_search is null or p_movie_search is null
    or p_announcement is null or length(p_announcement)>200 then raise invalid_parameter_value; end if;
  update private.app_settings set revision=revision+1,avatar_upload=p_avatar_upload,
    announcement=btrim(p_announcement),youtube_search=p_youtube_search,movie_search=p_movie_search
    where revision=p_revision;
  if not found then raise exception using errcode='40001',message='Settings changed'; end if;
  return public.admin_settings();
end;
$$;
create function public.admin_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_app_admin() then raise insufficient_privilege; end if;
  return jsonb_build_object(
    'accounts',(select count(*) from public.account_profiles p join auth.users u on u.id=p.id where u.is_anonymous is false),
    'admins',(select count(*) from public.account_profiles p join auth.users u on u.id=p.id where p.role='admin' and u.is_anonymous is false),
    'rooms',(select count(*) from public.rooms),
    'online',(select count(distinct m.user_id) from public.room_members m join auth.users u on u.id=m.user_id
      where m.left_at is null and m.last_seen_at>statement_timestamp()-interval '2 minutes' and u.is_anonymous is false),
    'updatedAt',statement_timestamp());
end;
$$;
create function public.admin_accounts(p_query text default '',p_page integer default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_items jsonb; v_total bigint;
begin
  if not private.is_app_admin() then raise insufficient_privilege; end if;
  if p_query is null or length(p_query)>40 or p_page is null or p_page not between 1 and 10000
    then raise invalid_parameter_value; end if;
  select count(*) into v_total from public.account_profiles p join auth.users u on u.id=p.id
    where u.is_anonymous is false and p.username ilike '%'||btrim(p_query)||'%';
  select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'username',p.username,'role',p.role,
    'createdAt',p.created_at,'rooms',(select count(*) from public.rooms r where r.host_id=p.id))
    order by p.created_at desc,p.id desc),'[]'::jsonb) into v_items
    from (select p.* from public.account_profiles p join auth.users u on u.id=p.id
      where u.is_anonymous is false and p.username ilike '%'||btrim(p_query)||'%'
      order by p.created_at desc,p.id desc limit 20 offset ((p_page-1)*20)) p;
  return jsonb_build_object('items',v_items,'total',v_total,'page',p_page);
end;
$$;
create function public.admin_rooms(p_query text default '',p_page integer default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_items jsonb; v_total bigint;
begin
  if not private.is_app_admin() then raise insufficient_privilege; end if;
  if p_query is null or length(p_query)>60 or p_page is null or p_page not between 1 and 10000
    then raise invalid_parameter_value; end if;
  select count(*) into v_total from public.rooms r
    where r.code ilike '%'||btrim(p_query)||'%' or r.title ilike '%'||btrim(p_query)||'%';
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'code',r.code,'title',r.title,
    'owner',coalesce(p.username,'สมาชิก'),'createdAt',r.created_at,
    'members',(select count(*) from public.room_members m where m.room_id=r.id and m.left_at is null
      and m.last_seen_at>statement_timestamp()-interval '2 minutes'))
    order by r.created_at desc,r.id desc),'[]'::jsonb) into v_items
    from (select * from public.rooms where code ilike '%'||btrim(p_query)||'%' or title ilike '%'||btrim(p_query)||'%'
      order by created_at desc,id desc limit 20 offset ((p_page-1)*20)) r
    left join public.account_profiles p on p.id=r.host_id;
  return jsonb_build_object('items',v_items,'total',v_total,'page',p_page);
end;
$$;
create table private.admin_action_log (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  target_id uuid references auth.users(id) on delete set null,
  action text not null,
  created_at timestamptz not null default clock_timestamp()
);
revoke all on private.admin_action_log from public,anon,authenticated;
create function public.admin_set_account_role(p_user_id uuid,p_expected_role public.account_role,p_role public.account_role)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_role public.account_role;
begin
  if not private.is_app_admin() then raise insufficient_privilege; end if;
  if p_user_id is null or p_expected_role is null or p_role is null then raise invalid_parameter_value; end if;
  perform pg_catalog.pg_advisory_xact_lock(140014);
  if not private.is_app_admin() then raise insufficient_privilege; end if;
  if p_user_id=auth.uid() and p_role<>'admin' then raise invalid_parameter_value; end if;
  select p.role into v_role from public.account_profiles p join auth.users u on u.id=p.id
    where p.id=p_user_id and u.is_anonymous is false for update of p;
  if not found then raise exception using errcode='P0002',message='Account not found'; end if;
  if v_role is distinct from p_expected_role then raise exception using errcode='40001',message='Account changed'; end if;
  if v_role is distinct from p_role then
    update public.account_profiles set role=p_role where id=p_user_id;
    delete from private.admin_action_log where created_at<statement_timestamp()-interval '90 days';
    insert into private.admin_action_log(actor_id,target_id,action)
      values(auth.uid(),p_user_id,'role:'||v_role::text||'->'||p_role::text);
  end if;
  return true;
end;
$$;

-- Keep existing membership checks and durable quotas behind the new switches.
alter function public.allow_youtube_room_search(uuid) set schema private;
alter function private.allow_youtube_room_search(uuid) rename to youtube_search_before_controls;
revoke all on function private.youtube_search_before_controls(uuid) from public,anon,authenticated;
alter function public.allow_omdb_room_search(uuid) set schema private;
alter function private.allow_omdb_room_search(uuid) rename to movie_search_before_controls;
revoke all on function private.movie_search_before_controls(uuid) from public,anon,authenticated;
create function public.allow_youtube_room_search(p_room_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_room_member(p_room_id) or not exists(select 1 from auth.users where id=auth.uid() and is_anonymous is false)
    then raise insufficient_privilege; end if;
  if not (select youtube_search from private.app_settings) then return 'disabled'; end if;
  return private.youtube_search_before_controls(p_room_id);
end;
$$;
create function public.allow_omdb_room_search(p_room_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_room_member(p_room_id) or not exists(select 1 from auth.users where id=auth.uid() and is_anonymous is false)
    then raise insufficient_privilege; end if;
  if not (select movie_search from private.app_settings) then return 'disabled'; end if;
  return private.movie_search_before_controls(p_room_id);
end;
$$;
revoke all on function public.admin_settings(),public.save_app_management(integer,boolean,text,boolean,boolean),
  public.admin_overview(),public.admin_accounts(text,integer),public.admin_rooms(text,integer),
  public.admin_set_account_role(uuid,public.account_role,public.account_role),
  public.allow_youtube_room_search(uuid),public.allow_omdb_room_search(uuid) from public,anon;
grant execute on function public.admin_settings(),public.save_app_management(integer,boolean,text,boolean,boolean),
  public.admin_overview(),public.admin_accounts(text,integer),public.admin_rooms(text,integer),
  public.admin_set_account_role(uuid,public.account_role,public.account_role),
  public.allow_youtube_room_search(uuid),public.allow_omdb_room_search(uuid) to authenticated;
