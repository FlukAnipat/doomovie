-- Apply after 031. Read-only compatibility reporting: never repair DDL or
-- unlock a service from an authenticated runtime request.
create or replace function public.admin_screen_readiness() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  if not private.is_app_admin() then raise insufficient_privilege; end if;
  return jsonb_build_object(
    'policyPresent',exists(select 1 from private.source_access where key='screen'),
    'policyCompatible',not exists (
      select 1 from pg_catalog.pg_constraint c
      where c.conrelid='private.source_access'::regclass
        and c.conname='source_access_key_check'
        and c.contype='c'
        and position('''screen''' in pg_catalog.pg_get_constraintdef(c.oid))=0
    ),
    'signalingReady',to_regclass('private.screen_sessions') is not null
      and to_regclass('private.screen_signals') is not null
      and to_regprocedure('public.start_room_screen(uuid)') is not null
      and to_regprocedure('public.stop_room_screen(uuid,uuid)') is not null
      and to_regprocedure('public.send_room_screen_signal(uuid,uuid,uuid,text,jsonb)') is not null,
    'statusReady',to_regprocedure('public.room_screen_status(uuid,bigint,boolean)') is not null);
end;
$$;
create or replace function public.restore_screen_policy() returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_ready jsonb;
begin
  if not private.is_app_admin() then raise insufficient_privilege; end if;
  v_ready:=public.admin_screen_readiness();
  if not (v_ready->>'policyCompatible')::boolean then
    raise exception using errcode='23514',message='Screen policy schema requires operator repair';
  end if;
  if not (v_ready->>'signalingReady')::boolean or not (v_ready->>'statusReady')::boolean
    then raise exception using errcode='55000',message='Screen backend installation incomplete'; end if;
  insert into private.source_access(key,locked) values('screen',true) on conflict(key) do nothing;
  return public.admin_source_access();
end;
$$;
revoke all on function public.admin_screen_readiness(),public.restore_screen_policy() from public,anon;
grant execute on function public.admin_screen_readiness(),public.restore_screen_policy() to authenticated;
