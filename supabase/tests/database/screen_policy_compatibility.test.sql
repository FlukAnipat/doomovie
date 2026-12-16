begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(6);
insert into auth.users(id,role,aud,is_anonymous,raw_user_meta_data) values
('b3200000-0000-4000-8000-000000000001','authenticated','authenticated',false,'{"username":"screen_compat_admin"}'),
('b3200000-0000-4000-8000-000000000002','authenticated','authenticated',false,'{"username":"screen_compat_user"}');
update public.account_profiles set role='admin' where username='screen_compat_admin';
delete from private.source_access where key='screen';
alter table private.source_access drop constraint source_access_key_check;
alter table private.source_access add constraint source_access_key_check
  check(key in ('youtube','netflix','links','uploads','movies'));
set local role authenticated;
set local request.jwt.claims='{"sub":"b3200000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(public.admin_screen_readiness()->>'policyCompatible','false','legacy whitelist diagnosed before mutation');
select throws_ok($q$select public.restore_screen_policy()$q$,'23514','Screen policy schema requires operator repair','runtime never silently changes the whitelist');
reset role;
alter table private.source_access drop constraint source_access_key_check;
alter table private.source_access add constraint source_access_key_check
  check(key in ('youtube','netflix','links','uploads','movies','screen'));
set local role authenticated;
select is(public.admin_screen_readiness()->>'policyCompatible','true','repaired whitelist recognized');
select lives_ok($q$select public.restore_screen_policy()$q$,'explicit restore works after operator repair');
select is(public.my_source_access()->>'screen','false','new policy remains locked');
set local request.jwt.claims='{"sub":"b3200000-0000-4000-8000-000000000002","role":"authenticated"}';
select throws_ok($q$select public.admin_screen_readiness()$q$,'42501',null,'members cannot inspect schema readiness');
select * from finish();
rollback;
