begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(15);
insert into auth.users(id,role,aud,is_anonymous,raw_user_meta_data)
values
('a0000000-0000-4000-8000-000000000001','authenticated','authenticated',false,'{"username":"admin_test"}'),
('a0000000-0000-4000-8000-000000000002','authenticated','authenticated',false,'{"username":"member_test","role":"admin"}');
update public.account_profiles set role='admin' where id='a0000000-0000-4000-8000-000000000001';
select ok(not has_table_privilege('authenticated','public.account_profiles','UPDATE'),'members cannot grant admin');
select ok(not has_table_privilege('authenticated','private.app_settings','UPDATE'),'settings are private');
select ok(not has_function_privilege('anon','public.admin_settings()','EXECUTE'),'anonymous cannot read admin settings');
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is(public.my_profile()->>'role','user','editable role metadata grants no authority');
select throws_ok($q$select public.admin_settings()$q$,'42501',null,'members denied admin read');
select throws_ok($q$select public.save_admin_settings(0,false,'test')$q$,'42501',null,'members denied admin write');
select is(public.save_my_profile('ชื่อใหม่',null)->>'displayName','ชื่อใหม่','own display name editable');
select is(public.my_profile()->>'username','member_test','username unchanged');
select throws_ok($q$select public.save_my_profile(' ',null)$q$,'22023',null,'blank name denied');
select throws_ok($q$select public.save_my_profile('Test','a0000000-0000-4000-8000-000000000001/avatar.webp')$q$,'22023',null,'cross-user avatar denied');
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(public.my_profile()->>'role','admin','database grant authorizes admin');
select is(public.save_admin_settings(0,false,'Notice')->>'avatarUpload','false','admin can lock uploads');
select throws_ok($q$select public.save_admin_settings(0,true,'stale')$q$,'40001',null,'stale settings cannot overwrite');
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000002","role":"authenticated"}';
select ok(not private.can_upload_avatar('a0000000-0000-4000-8000-000000000002/avatar.webp'),'storage lock enforced for direct API');
reset role;
update public.account_profiles set role='user' where id='a0000000-0000-4000-8000-000000000001';
set local role authenticated;
set local request.jwt.claims = '{"sub":"a0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok($q$select public.admin_settings()$q$,'42501',null,'revocation applies without token refresh');
select * from finish();
rollback;
