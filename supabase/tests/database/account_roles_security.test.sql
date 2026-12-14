begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(11);
insert into auth.users(id,role,aud,is_anonymous,raw_user_meta_data) values
('d0000000-0000-4000-8000-000000000001','authenticated','authenticated',false,'{"username":"role_admin","role":"admin"}'),
('d0000000-0000-4000-8000-000000000002','authenticated','authenticated',false,'{"username":"role_user"}');
select is((select role::text from public.account_profiles where username='role_admin'),'user','registration ignores editable role metadata');
select throws_ok($q$update public.account_profiles set role='owner' where username='role_admin'$q$,'22P02',null,'role enum accepts only admin/user');
set local role authenticated;
set local request.jwt.claims='{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok($q$update public.account_profiles set role='admin' where username='role_admin'$q$,'42501',null,'user cannot self-promote');
select is(public.my_profile()->>'role','user','own profile exposes canonical user role');
select throws_ok($q$select public.admin_settings()$q$,'42501',null,'normal user denied admin settings');
reset role;
update public.account_profiles set role='admin' where username='role_admin';
set local role authenticated;
set local request.jwt.claims='{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(public.my_profile()->>'role','admin','trusted column update grants admin');
select lives_ok($q$select public.admin_settings()$q$,'admin can read settings immediately');
select is(public.save_my_profile('New name',null)->>'role','admin','normal profile edit preserves role');
reset role;
update public.account_profiles set role='user' where username='role_admin';
set local role authenticated;
set local request.jwt.claims='{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok($q$select public.admin_settings()$q$,'42501',null,'column revocation applies without token refresh');
reset role;
-- Even a future broad edit grant cannot bypass the role-protection trigger.
grant update on public.account_profiles to authenticated;
create policy pgtemp_test_profile_update on public.account_profiles for update to authenticated
using (id=auth.uid()) with check (id=auth.uid());
set local role authenticated;
set local request.jwt.claims='{"sub":"d0000000-0000-4000-8000-000000000002","role":"authenticated"}';
select throws_ok($q$update public.account_profiles set role='admin' where username='role_user'$q$,'42501',null,'trigger blocks self-promotion despite broader grants');
select is(public.my_profile()->>'role','user','blocked promotion does not change role');
select * from finish();
rollback;
