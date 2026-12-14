begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(11);
insert into auth.users(id,role,aud,is_anonymous,raw_user_meta_data) values
('f0000000-0000-4000-8000-000000000001','authenticated','authenticated',false,'{"username":"access_admin"}'),
('f0000000-0000-4000-8000-000000000002','authenticated','authenticated',false,'{"username":"access_user"}');
update public.account_profiles set role='admin' where username='access_admin';
update private.app_settings set avatar_upload=false,youtube_search=false,movie_search=false;
set local role authenticated;
set local request.jwt.claims='{"sub":"f0000000-0000-4000-8000-000000000002","role":"authenticated"}';
select throws_ok($q$select public.admin_feature_access()$q$,'42501',null,'member cannot inspect admin feature policies');
select throws_ok($q$select public.save_admin_feature_access('shop',0,false)$q$,'42501',null,'member cannot unlock features');
select is(public.my_profile()->>'avatarUpload','false','member avatar upload remains locked');
select ok(not private.can_upload_avatar(auth.uid()::text||'/avatar.webp'),'storage enforces member avatar lock');
set local request.jwt.claims='{"sub":"f0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(public.my_profile()->>'avatarUpload','true','admin can test avatar uploads');
select ok(private.can_upload_avatar(auth.uid()::text||'/avatar.webp'),'storage permits own admin upload');
select ok(not private.can_upload_avatar('f0000000-0000-4000-8000-000000000002/avatar.webp'),'admin does not gain another account avatar access');
select is(jsonb_array_length(public.admin_feature_access()),6,'all planned feature policies available to admin');
select lives_ok($q$select public.save_admin_feature_access('shop',0,false)$q$,'admin controls unlock policy');
select throws_ok($q$select public.save_admin_feature_access('shop',0,true)$q$,'40001',null,'stale switch rejected');
select is((select item->>'available' from jsonb_array_elements(public.admin_feature_access()) item where item->>'key'='shop'),'false','unlock never pretends an unimplemented shop exists');
select * from finish();
rollback;
