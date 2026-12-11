-- Review/run after 006; all fixtures and mutations roll back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(15);
insert into auth.users(id,role,aud,is_anonymous) values
 ('60000000-0000-4000-8000-000000000001','authenticated','authenticated',false),
 ('60000000-0000-4000-8000-000000000002','authenticated','authenticated',false);
create temporary table pg_temp.queue_room(id uuid);
grant select,insert on pg_temp.queue_room to authenticated;
select ok(not has_table_privilege('authenticated','private.room_queue_items','SELECT'),'queue storage is private');
select ok(not has_function_privilege('anon','public.room_queue(uuid)','EXECUTE'),'anonymous API cannot read queue');
set local role authenticated;
set local request.jwt.claims = '{"sub":"60000000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false}';
insert into pg_temp.queue_room select id from public.create_room('QTS7K2','queue host');
select is(public.enqueue_room_youtube((select id from pg_temp.queue_room),'61000000-0000-4000-8000-000000000001','abcdefghijk','first',30)->'state'->>'status','playing','first admission starts playing immediately');
select is(public.enqueue_room_youtube((select id from pg_temp.queue_room),'61000000-0000-4000-8000-000000000001','abcdefghijk','first',30)->>'applied','false','retry is idempotent even after item starts');
select is(public.enqueue_room_youtube((select id from pg_temp.queue_room),'61000000-0000-4000-8000-000000000002','lmnopqrstuv','second',0)->'state'->'source'->>'ref','abcdefghijk','enqueue does not interrupt current source');
select is(jsonb_array_length(public.room_queue((select id from pg_temp.queue_room))->'items'),1,'one item waits in queue');
set local request.jwt.claims = '{"sub":"60000000-0000-4000-8000-000000000002","role":"authenticated","is_anonymous":false}';
select throws_ok($q$select public.room_queue((select id from pg_temp.queue_room))$q$,'42501',null,'outsider cannot read queue');
select public.join_room('QTS7K2','queue guest');
select is(jsonb_array_length(public.room_queue((select id from pg_temp.queue_room))->'items'),1,'room viewer can read shared queue');
select throws_ok($q$select public.enqueue_room_youtube((select id from pg_temp.queue_room),'61000000-0000-4000-8000-000000000003','123456789ab','guest',0)$q$,'42501',null,'default viewer cannot enqueue');
set local request.jwt.claims = '{"sub":"60000000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false}';
select is(public.advance_room_queue((select id from pg_temp.queue_room),1,true,120)->'state'->'source'->>'ref','lmnopqrstuv','completion advances FIFO atomically');
select is(public.advance_room_queue((select id from pg_temp.queue_room),1,true,120)->>'applied','false','duplicate/stale completion does not skip a second song');
select is(public.advance_room_queue((select id from pg_temp.queue_room),2,true,120)->'state'->>'status','paused','last completion pauses instead of looping');
select is(public.enqueue_room_youtube((select id from pg_temp.queue_room),'61000000-0000-4000-8000-000000000004','123456789ab','third',0)->'state'->>'status','playing','admission after drained queue starts immediately');
select public.set_room_control((select id from pg_temp.queue_room),false);
set local request.jwt.claims = '{"sub":"60000000-0000-4000-8000-000000000002","role":"authenticated","is_anonymous":false}';
select is(public.enqueue_room_youtube((select id from pg_temp.queue_room),'61000000-0000-4000-8000-000000000005','23456789abc','shared control',0)->>'applied','true','shared-control member can explicitly enqueue');
select throws_ok($q$select public.advance_room_queue((select id from pg_temp.queue_room),4,true,120)$q$,'42501',null,'shared-control guest cannot coordinate automatic completion');
select * from finish();
rollback;
