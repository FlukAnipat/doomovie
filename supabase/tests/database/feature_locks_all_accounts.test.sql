begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(4);
insert into auth.users(id,role,aud,is_anonymous,raw_user_meta_data) values
('b2500000-0000-4000-8000-000000000001','authenticated','authenticated',false,'{"username":"locks_admin"}');
update public.account_profiles set role='admin' where username='locks_admin';
update private.source_access set locked=true where key='links';
update private.feature_access set locked=true where key='checkin';
set local role authenticated;
set local request.jwt.claims='{"sub":"b2500000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(public.my_source_access()->>'links','false','admin sees a locked source as unavailable');
select throws_ok($q$select public.claim_daily_reward()$q$,'42501',null,'admin cannot grant self a locked daily reward');
select lives_ok($q$select public.admin_source_access()$q$,'admin retains lock management');
select lives_ok($q$select public.admin_feature_access()$q$,'admin retains reward lock management');
select * from finish();
rollback;
