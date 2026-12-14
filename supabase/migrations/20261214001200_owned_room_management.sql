-- Review/apply after 011. Existing projects must not rerun setup.sql.
alter table public.rooms
  add column title text not null default '' check (length(title) <= 60 and title !~ '[[:cntrl:]]'),
  add column management_rev bigint not null default 0 check (management_rev >= 0);
create index rooms_host_created_idx on public.rooms(host_id,created_at desc,id desc);

create function private.version_room_management() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.title is distinct from old.title or new.host_only_control is distinct from old.host_only_control then
    new.management_rev := old.management_rev + 1;
    new.updated_at := clock_timestamp();
  end if;
  return new;
end;
$$;
create trigger version_room_management before update of title, host_only_control on public.rooms
for each row execute function private.version_room_management();
revoke all on function private.version_room_management() from public, anon, authenticated;

create function private.notify_room_management() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    perform realtime.send(jsonb_build_object('roomId', old.id), 'room_changed',
      'room:' || old.channel_id::text || ':state', true);
    return old;
  end if;
  if new.title is distinct from old.title or new.host_only_control is distinct from old.host_only_control then
    perform realtime.send(jsonb_build_object('roomId', new.id), 'room_changed',
      'room:' || new.channel_id::text || ':state', true);
  end if;
  return new;
end;
$$;
create trigger notify_room_management_update after update of title, host_only_control on public.rooms
for each row execute function private.notify_room_management();
create trigger notify_room_management_delete before delete on public.rooms
for each row execute function private.notify_room_management();
revoke all on function private.notify_room_management() from public, anon, authenticated;

create function public.my_owned_rooms(p_page integer default 1) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_items jsonb;
begin
  if not exists (select 1 from auth.users where id=auth.uid() and is_anonymous is false)
    then raise insufficient_privilege; end if;
  if p_page is null or p_page not between 1 and 10000 then raise invalid_parameter_value; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'code',r.code,'title',r.title,
    'hostOnlyControl',r.host_only_control,'createdAt',r.created_at,'revision',r.management_rev)
    order by r.created_at desc,r.id desc),'[]'::jsonb) into v_items
  from (select * from public.rooms where host_id=auth.uid()
    order by created_at desc,id desc limit 12 offset ((p_page-1)*12)) r;
  return jsonb_build_object('items',v_items,'total',
    (select count(*) from public.rooms where host_id=auth.uid()),'page',p_page);
end;
$$;
create function public.save_owned_room(p_room_id uuid, p_revision bigint, p_title text, p_host_only boolean)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_room public.rooms;
begin
  if not exists (select 1 from auth.users where id=auth.uid() and is_anonymous is false)
    then raise insufficient_privilege; end if;
  select * into v_room from public.rooms where id=p_room_id for update;
  if not found or v_room.host_id is distinct from auth.uid() then raise insufficient_privilege; end if;
  if p_revision is null or p_revision <> v_room.management_rev
    then raise exception using errcode='40001',message='Room changed'; end if;
  if p_title is null or length(btrim(p_title)) not between 1 and 60
    or p_title ~ '[[:cntrl:]]' or p_host_only is null then raise invalid_parameter_value; end if;
  update public.rooms set title=btrim(p_title),host_only_control=p_host_only where id=p_room_id;
  return true;
end;
$$;
create function public.delete_owned_room(p_room_id uuid, p_revision bigint)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_room public.rooms;
begin
  if not exists (select 1 from auth.users where id=auth.uid() and is_anonymous is false)
    then raise insufficient_privilege; end if;
  select * into v_room from public.rooms where id=p_room_id for update;
  if not found or v_room.host_id is distinct from auth.uid() then raise insufficient_privilege; end if;
  if p_revision is null or p_revision <> v_room.management_rev
    then raise exception using errcode='40001',message='Room changed'; end if;
  delete from public.rooms where id=p_room_id;
  return true;
end;
$$;
revoke all on function public.my_owned_rooms(integer),public.save_owned_room(uuid,bigint,text,boolean),
  public.delete_owned_room(uuid,bigint) from public,anon;
grant execute on function public.my_owned_rooms(integer),public.save_owned_room(uuid,bigint,text,boolean),
  public.delete_owned_room(uuid,bigint) to authenticated;
