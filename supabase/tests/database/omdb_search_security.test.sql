-- Review/run after 009. All fixtures and counter changes roll back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(10);
insert into auth.users(id,role,aud,is_anonymous)
select ('90000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid,
  'authenticated','authenticated',n = 4 from generate_series(1,4) n;
create temporary table pg_temp.omdb_room(id uuid);
grant select,insert on pg_temp.omdb_room to authenticated;
delete from private.omdb_search_limits
where bucket = 'day:' || to_char(statement_timestamp() at time zone 'UTC','YYYY-MM-DD');
select ok(not has_function_privilege('anon','public.allow_omdb_room_search(uuid)','EXECUTE'),'anonymous API role cannot search OMDb');
select ok(not has_table_privilege('authenticated','private.omdb_search_limits','SELECT'),'OMDb counters are private');
set local role authenticated;
set local request.jwt.claims = '{"sub":"90000000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false}';
insert into pg_temp.omdb_room select id from public.create_room('MTS7K2','movie host');
select is(public.allow_omdb_room_search((select id from pg_temp.omdb_room)), 'ok', 'registered host can search');
set local request.jwt.claims = '{"sub":"90000000-0000-4000-8000-000000000002","role":"authenticated","is_anonymous":false}';
select public.join_room('MTS7K2','movie guest');
select is(public.allow_omdb_room_search((select id from pg_temp.omdb_room)), 'ok', 'member can search without playback control');
set local request.jwt.claims = '{"sub":"90000000-0000-4000-8000-000000000003","role":"authenticated","is_anonymous":false}';
select throws_ok($q$select public.allow_omdb_room_search((select id from pg_temp.omdb_room))$q$,'42501',null,'outsider cannot search');
set local request.jwt.claims = '{"sub":"90000000-0000-4000-8000-000000000004","role":"authenticated","is_anonymous":true}';
select throws_ok($q$select public.allow_omdb_room_search((select id from pg_temp.omdb_room))$q$,'42501',null,'anonymous account cannot search');
set local request.jwt.claims = '{"sub":"90000000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false}';
select ok((select bool_and(public.allow_omdb_room_search((select id from pg_temp.omdb_room)) = 'ok') from generate_series(2,20)), 'first twenty calls per minute allowed');
select is(public.allow_omdb_room_search((select id from pg_temp.omdb_room)), 'rate', 'twenty-first call blocked');
reset role;
update private.omdb_search_limits set hits=900 where bucket='day:' || to_char(statement_timestamp() at time zone 'UTC','YYYY-MM-DD');
set local role authenticated;
set local request.jwt.claims = '{"sub":"90000000-0000-4000-8000-000000000002","role":"authenticated","is_anonymous":false}';
select is(public.allow_omdb_room_search((select id from pg_temp.omdb_room)), 'budget', 'application daily budget enforced');
select is((select state->>'rev' from public.rooms where id=(select id from pg_temp.omdb_room)), '0', 'metadata never changes playback revision');
select * from finish();
rollback;
