begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(6);
insert into auth.users(id,role,aud,is_anonymous,raw_user_meta_data) values
('b3000000-0000-4000-8000-000000000001','authenticated','authenticated',false,'{"username":"screen_ready_admin"}'),
('b3000000-0000-4000-8000-000000000002','authenticated','authenticated',false,'{"username":"screen_ready_user"}');
update public.account_profiles set role='admin' where username='screen_ready_admin';
delete from private.source_access where key='screen';
set local role authenticated;
set local request.jwt.claims='{"sub":"b3000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(public.admin_screen_readiness()->>'policyPresent','false','missing screen menu policy is diagnosed');
select is(public.admin_screen_readiness()->>'signalingReady','true','installed signaling recognized');
select is(public.admin_screen_readiness()->>'statusReady','true','hardened status signature recognized');
select public.restore_screen_policy();
select is(public.my_source_access()->>'screen','false','restored policy starts locked, never bypasses operator setting');
set local request.jwt.claims='{"sub":"b3000000-0000-4000-8000-000000000002","role":"authenticated"}';
select throws_ok($q$select public.admin_screen_readiness()$q$,'42501',null,'members cannot inspect setup');
select throws_ok($q$select public.restore_screen_policy()$q$,'42501',null,'members cannot restore policy');
select * from finish();
rollback;
