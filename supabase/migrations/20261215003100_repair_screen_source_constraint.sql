-- Apply after 030. Safe repair for projects with screen functions installed but
-- the original five-source whitelist still present. Do not rerun 016 or 019.
-- One DO statement keeps the constraint replacement atomic in SQL Editor too.
do $$
begin
  alter table private.source_access
    drop constraint if exists source_access_key_check;
  alter table private.source_access
    add constraint source_access_key_check
    check(key in ('youtube','netflix','links','uploads','movies','screen'));
end;
$$;

-- Older admin RPC definitions also omit screen from the implemented list.
-- Reporting only: preserve all existing locked/revision values.
create or replace function public.admin_source_access() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_app_admin() then raise insufficient_privilege; end if;
  return (select jsonb_agg(jsonb_build_object(
    'key',key,'locked',locked,'revision',revision,
    'available',case when key='screen' then
      to_regclass('private.screen_sessions') is not null
      and to_regclass('private.screen_signals') is not null
      and to_regprocedure('public.start_room_screen(uuid)') is not null
      and to_regprocedure('public.stop_room_screen(uuid,uuid)') is not null
      and to_regprocedure('public.send_room_screen_signal(uuid,uuid,uuid,text,jsonb)') is not null
      and to_regprocedure('public.room_screen_status(uuid,bigint,boolean)') is not null
    else key in ('youtube','links','movies') end
  ) order by key) from private.source_access);
end;
$$;
revoke all on function public.admin_source_access() from public,anon;
grant execute on function public.admin_source_access() to authenticated;
