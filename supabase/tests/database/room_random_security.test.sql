begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(7);
insert into auth.users(id,role,aud,is_anonymous,raw_user_meta_data) values
('b2400000-0000-4000-8000-000000000001','authenticated','authenticated',false,'{"username":"random_host"}'),
('b2400000-0000-4000-8000-000000000002','authenticated','authenticated',false,'{"username":"random_outside"}');
create temporary table pg_temp.random_room(id uuid);
grant select,insert on pg_temp.random_room to authenticated;
set local role authenticated;
set local request.jwt.claims='{"sub":"b2400000-0000-4000-8000-000000000001","role":"authenticated"}';
insert into pg_temp.random_room select id from public.create_room('RNDK27','random host');
select is(public.room_random_mode((select id from pg_temp.random_room))->>'enabled','false','random is opt-in');
select is(public.claim_room_random((select id from pg_temp.random_room)),null,'disabled mode cannot claim');
select is(public.room_random_mode((select id from pg_temp.random_room),true,0)->>'enabled','true','host enables random');
select ok(public.claim_room_random((select id from pg_temp.random_room)) is not null,'empty room receives one random lease');
select is(public.claim_room_random((select id from pg_temp.random_room)),null,'second host tab cannot duplicate batch');
select throws_ok($q$select public.room_random_mode((select id from pg_temp.random_room),false,0)$q$,'40001',null,'stale random toggle rejected');
set local request.jwt.claims='{"sub":"b2400000-0000-4000-8000-000000000002","role":"authenticated"}';
select throws_ok($q$select public.claim_room_random((select id from pg_temp.random_room))$q$,'42501',null,'outsider cannot start random batch');
select * from finish();
rollback;
