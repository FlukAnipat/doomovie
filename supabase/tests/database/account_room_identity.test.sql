begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(5);
insert into auth.users(id,role,aud,is_anonymous,raw_user_meta_data) values
('b2100000-0000-4000-8000-000000000001','authenticated','authenticated',false,'{"username":"identity_host"}');
update public.account_profiles set display_name='Fluk' where username='identity_host';
create temporary table pg_temp.identity_room(id uuid);
grant select,insert on pg_temp.identity_room to authenticated;
set local role authenticated;
set local request.jwt.claims='{"sub":"b2100000-0000-4000-8000-000000000001","role":"authenticated"}';
insert into pg_temp.identity_room select id from public.create_room('NMEK27','test');
select is((select nickname from public.room_members where user_id=auth.uid()),'Fluk','new room uses profile name instead of stale alias');
select lives_ok($q$select public.heartbeat_room((select id from pg_temp.identity_room),'spoofed',true)$q$,'legacy heartbeat remains compatible');
select is((select nickname from public.room_members where user_id=auth.uid()),'Fluk','client alias cannot replace account identity');
select is(public.save_my_profile(repeat('ก',40),null)->>'displayName',repeat('ก',40),'full forty-character profile name remains valid');
select is((select nickname from public.room_members where user_id=auth.uid()),repeat('ก',40),'profile save synchronizes current memberships without truncation');
select * from finish();
rollback;
