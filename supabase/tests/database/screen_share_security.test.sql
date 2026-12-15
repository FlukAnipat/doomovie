begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(13);
insert into auth.users(id,role,aud,is_anonymous,raw_user_meta_data) values
('b1900000-0000-4000-8000-000000000001','authenticated','authenticated',false,'{"username":"screen_host"}'),
('b1900000-0000-4000-8000-000000000002','authenticated','authenticated',false,'{"username":"screen_guest"}'),
('b1900000-0000-4000-8000-000000000003','authenticated','authenticated',false,'{"username":"screen_outside"}');
create temporary table pg_temp.screen_test(room_id uuid,session_id uuid);
grant select,insert,update on pg_temp.screen_test to authenticated;
select ok(not has_table_privilege('authenticated','private.screen_signals','SELECT'),'signaling not directly exposed');
set local role authenticated;
set local request.jwt.claims='{"sub":"b1900000-0000-4000-8000-000000000001","role":"authenticated"}';
insert into pg_temp.screen_test(room_id) select id from public.create_room('SCRK27','screen host');
update pg_temp.screen_test set session_id=public.start_room_screen(room_id);
select ok((select session_id is not null from pg_temp.screen_test),'host can begin sharing');
select is(public.room_screen_status((select room_id from pg_temp.screen_test),0)#>>'{session,owner}',
  'b1900000-0000-4000-8000-000000000001','status exposes authorized host session');
select throws_ok($q$select public.enqueue_room_youtube((select room_id from pg_temp.screen_test),
  'b1900000-0000-4000-8000-000000000004','dQw4w9WgXcQ','Screen test',0)$q$,
  '42501',null,'normal source cannot play over live screen audio');
set local request.jwt.claims='{"sub":"b1900000-0000-4000-8000-000000000003","role":"authenticated"}';
select throws_ok($q$select public.room_screen_status((select room_id from pg_temp.screen_test),0)$q$,'42501',null,'outsider cannot discover signaling');
select throws_ok($q$select public.start_room_screen((select room_id from pg_temp.screen_test))$q$,'42501',null,'outsider cannot publish');
set local request.jwt.claims='{"sub":"b1900000-0000-4000-8000-000000000002","role":"authenticated"}';
select id from public.join_room('SCRK27','screen guest');
select throws_ok($q$select public.start_room_screen((select room_id from pg_temp.screen_test))$q$,'42501',null,'guest cannot replace broadcaster');
select ok(public.send_room_screen_signal((select room_id from pg_temp.screen_test),(select session_id from pg_temp.screen_test),
  'b1900000-0000-4000-8000-000000000001','ready','{}'),'guest can request screen');
select throws_ok($q$select public.send_room_screen_signal((select room_id from pg_temp.screen_test),(select session_id from pg_temp.screen_test),
  'b1900000-0000-4000-8000-000000000001','offer','{}')$q$,'42501',null,'guest cannot impersonate screen offer');
select is(jsonb_array_length(public.room_screen_status((select room_id from pg_temp.screen_test),0)->'signals'),0,'recipient sees only own messages');
set local request.jwt.claims='{"sub":"b1900000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(jsonb_array_length(public.room_screen_status((select room_id from pg_temp.screen_test),0)->'signals'),1,'host receives viewer request');
select ok(public.stop_room_screen((select room_id from pg_temp.screen_test),(select session_id from pg_temp.screen_test)),'host can stop');
select is(public.room_screen_status((select room_id from pg_temp.screen_test),0)->'session','null'::jsonb,'stop removes discoverable session');
select * from finish();
rollback;
