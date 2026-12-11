-- Review/run the ENTIRE file in SQL Editor after migration 004. Fixtures roll back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(14);
insert into auth.users(id, role, aud, email, is_anonymous, raw_user_meta_data)
values
 ('20000000-0000-4000-8000-000000000001','authenticated','authenticated','one@example.invalid',false,'{"username":"member_one"}'),
 ('20000000-0000-4000-8000-000000000002','authenticated','authenticated','two@example.invalid',false,'{"username":"member_two"}'),
 ('20000000-0000-4000-8000-000000000003','authenticated','authenticated',null,true,'{}');
select ok((select relrowsecurity from pg_class where oid = 'public.account_profiles'::regclass), 'profiles has RLS');
select ok(not has_function_privilege('anon','public.account_login_email(text)','EXECUTE'), 'anon cannot resolve emails');
select ok(not has_function_privilege('authenticated','public.account_login_email(text)','EXECUTE'), 'members cannot resolve emails');
select ok(not has_function_privilege('authenticated','public.consume_account_login(text,text)','EXECUTE'), 'members cannot alter rate buckets');
select ok(not has_table_privilege('authenticated','public.account_profiles','UPDATE'), 'no direct profile updates');
select throws_ok($q$insert into auth.users(id,raw_user_meta_data) values ('20000000-0000-4000-8000-000000000004','{"username":"MEMBER_ONE"}')$q$, '23505', null, 'username is normalized and unique');
select throws_ok($q$update auth.users set raw_user_meta_data='{"username":"new_name"}' where id='20000000-0000-4000-8000-000000000001'$q$, '22023', null, 'username cannot be replaced through metadata');
set local role authenticated;
set local request.jwt.claims = '{"sub":"20000000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false}';
select is((select count(*)::integer from public.account_profiles), 1, 'can read only own profile');
select lives_ok($q$select public.create_room('ACC7K2','member_one')$q$, 'registered member can create a room');
set local request.jwt.claims = '{"sub":"20000000-0000-4000-8000-000000000003","role":"authenticated","is_anonymous":true}';
select throws_ok($q$select public.create_room('ANN7K2','guest')$q$, '42501', null, 'anonymous cannot create new rooms');
select throws_ok($q$select public.join_room('ACC7K2','guest')$q$, '42501', null, 'anonymous cannot join new memberships');
reset role;
select is(public.account_login_email('member_one'), 'one@example.invalid', 'server lookup uses registry and Auth email');
select ok((select bool_and(public.consume_account_login(repeat('a',64),repeat('b',64))) from generate_series(1,10)), 'first ten identity attempts allowed');
select ok(not public.consume_account_login(repeat('a',64),repeat('b',64)), 'eleventh identity attempt rate limited');
select * from finish();
rollback;
