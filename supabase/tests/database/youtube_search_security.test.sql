-- Optional: run after migration 005. All fixtures/counter changes roll back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(12);
insert into auth.users(id,role,aud,is_anonymous)
select ('30000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid,
  'authenticated','authenticated',n = 4 from generate_series(1,4) n;
create temporary table pg_temp.search_test_room(id uuid);
grant select,insert on pg_temp.search_test_room to authenticated;
-- Isolate only this day's app-budget bucket inside the rollback transaction.
delete from private.youtube_search_limits
where bucket = 'day:' || to_char(statement_timestamp() at time zone 'America/Los_Angeles','YYYY-MM-DD');
select ok(not has_function_privilege('anon','public.allow_youtube_room_search(uuid)','EXECUTE'),'anonymous API role cannot search');
select ok(not has_table_privilege('authenticated','private.youtube_search_limits','SELECT'),'counters are private');
set local role authenticated;
set local request.jwt.claims = '{"sub":"30000000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false}';
insert into pg_temp.search_test_room select id from public.create_room('YTS7K2','search host');
select is(public.allow_youtube_room_search((select id from pg_temp.search_test_room)), 'ok', 'host can search');
set local request.jwt.claims = '{"sub":"30000000-0000-4000-8000-000000000002","role":"authenticated","is_anonymous":false}';
select public.join_room('YTS7K2','search guest');
select is(public.allow_youtube_room_search((select id from pg_temp.search_test_room)), 'ok', 'registered member can search without shared playback authority after 007');
set local request.jwt.claims = '{"sub":"30000000-0000-4000-8000-000000000003","role":"authenticated","is_anonymous":false}';
select throws_ok($q$select public.allow_youtube_room_search((select id from pg_temp.search_test_room))$q$,'42501',null,'outsider cannot search a room');
set local request.jwt.claims = '{"sub":"30000000-0000-4000-8000-000000000004","role":"authenticated","is_anonymous":true}';
select throws_ok($q$select public.allow_youtube_room_search((select id from pg_temp.search_test_room))$q$,'42501',null,'anonymous user cannot search');
set local request.jwt.claims = '{"role":"authenticated"}';
select throws_ok($q$select public.allow_youtube_room_search((select id from pg_temp.search_test_room))$q$,'42501',null,'missing identity cannot search');
set local request.jwt.claims = '{"sub":"30000000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false}';
select ok((select bool_and(public.allow_youtube_room_search((select id from pg_temp.search_test_room)) = 'ok') from generate_series(2,20)), 'remaining first twenty user attempts allowed');
select is(public.allow_youtube_room_search((select id from pg_temp.search_test_room)), 'rate', 'twenty-first user attempt blocked');
select public.set_room_control((select id from pg_temp.search_test_room),false);
set local request.jwt.claims = '{"sub":"30000000-0000-4000-8000-000000000002","role":"authenticated","is_anonymous":false}';
select is(public.allow_youtube_room_search((select id from pg_temp.search_test_room)), 'ok', 'shared-control member can search');
reset role;
update private.youtube_search_limits set hits=80
where bucket='day:' || to_char(statement_timestamp() at time zone 'America/Los_Angeles','YYYY-MM-DD');
set local role authenticated;
select is(public.allow_youtube_room_search((select id from pg_temp.search_test_room)), 'budget', 'global application budget enforced');
select is((select state->>'rev' from public.rooms where id=(select id from pg_temp.search_test_room)), '0', 'search never changes canonical playback revision');
select * from finish();
rollback;
