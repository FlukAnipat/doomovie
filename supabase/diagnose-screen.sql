-- Read-only: run in the project's SQL editor to inspect installation.
-- Does not change locks, capture a screen, or disclose user/room information.
select
  exists(select 1 from private.source_access where key='screen') as screen_policy_exists,
  (select locked from private.source_access where key='screen') as screen_locked,
  to_regclass('private.screen_sessions') is not null as screen_sessions_installed,
  to_regclass('private.screen_signals') is not null as screen_signals_installed,
  to_regprocedure('public.start_room_screen(uuid)') is not null as screen_start_installed,
  to_regprocedure('public.send_room_screen_signal(uuid,uuid,uuid,text,jsonb)') is not null as screen_signaling_installed,
  to_regprocedure('public.room_screen_status(uuid,bigint,boolean)') is not null as screen_status_hardening_installed;
