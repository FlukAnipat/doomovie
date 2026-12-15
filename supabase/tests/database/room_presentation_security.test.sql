begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(6);
insert into auth.users(id,role,aud,is_anonymous,raw_user_meta_data) values
('b2300000-0000-4000-8000-000000000001','authenticated','authenticated',false,'{"username":"presentation_one"}'),
('b2300000-0000-4000-8000-000000000002','authenticated','authenticated',false,'{"username":"presentation_out"}');
update public.account_profiles set display_name='Fluk' where username='presentation_one';
insert into private.reward_wallets(user_id,color,effect)
values('b2300000-0000-4000-8000-000000000001','color_mint','effect_glow');
create temporary table pg_temp.presentation_room(id uuid);
grant select,insert on pg_temp.presentation_room to authenticated;
set local role authenticated;
set local request.jwt.claims='{"sub":"b2300000-0000-4000-8000-000000000001","role":"authenticated"}';
insert into pg_temp.presentation_room select id from public.create_room('PRSK27','old_name');
select is(public.room_account_profiles((select id from pg_temp.presentation_room))#>>'{0,displayName}','Fluk','presentation exposes display name');
select is(public.room_account_profiles((select id from pg_temp.presentation_room))#>>'{0,color}','mint','equipped name color exposed');
select is(public.room_account_profiles((select id from pg_temp.presentation_room))#>>'{0,effect}','glow','equipped name effect exposed');
select ok(not (public.room_account_profiles((select id from pg_temp.presentation_room))->0 ? 'username'),'username is not the displayed identity');
set local request.jwt.claims='{"sub":"b2300000-0000-4000-8000-000000000002","role":"authenticated"}';
select throws_ok($q$select public.room_account_profiles((select id from pg_temp.presentation_room))$q$,'42501',null,'outsider cannot enumerate room profiles');
select ok(not private.may_read_room_avatar('b2300000-0000-4000-8000-000000000001/avatar.webp'),'outsider cannot read avatar');
select * from finish();
rollback;
