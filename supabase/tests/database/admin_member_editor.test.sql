begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(13);
insert into auth.users(id,role,aud,is_anonymous,raw_user_meta_data) values
('b3700000-0000-4000-8000-000000000001','authenticated','authenticated',false,'{"username":"edit_admin"}'),
('b3700000-0000-4000-8000-000000000002','authenticated','authenticated',false,'{"username":"edit_target"}');
update public.account_profiles set role='admin' where id='b3700000-0000-4000-8000-000000000001';
update private.reward_settings set level_base=100,level_step=50;
select ok(not has_table_privilege('authenticated','private.member_edit_audit','SELECT'),'audit is private');
select ok(not has_function_privilege('anon','public.admin_save_member_details(uuid,jsonb,jsonb,text)','EXECUTE'),'anonymous cannot edit');
create temporary table pg_temp.edit_snapshot(v jsonb);
grant all on pg_temp.edit_snapshot to authenticated;
set local role authenticated;
set local request.jwt.claims='{"sub":"b3700000-0000-4000-8000-000000000001","role":"authenticated"}';
insert into pg_temp.edit_snapshot select public.admin_member_details('b3700000-0000-4000-8000-000000000002')->'values';
select lives_ok($q$select public.admin_save_member_details('b3700000-0000-4000-8000-000000000002',
  (select v from pg_temp.edit_snapshot),
  '{"displayName":"Updated","coins":500,"xp":250,"checkins":5,"genre":"Rock","artist":"Artist"}','Manual correction')$q$,'admin correction succeeds');
select is(public.admin_member_details('b3700000-0000-4000-8000-000000000002')#>>'{values,coins}','500','coins changed');
select is(public.admin_member_details('b3700000-0000-4000-8000-000000000002')->>'level','3','level computed from XP');
reset role;
update private.feature_access set locked=false where key='leaderboard';
update private.account_usage set seconds=100000 where user_id='b3700000-0000-4000-8000-000000000002';
set local role authenticated;
select is(public.member_statistics()#>>'{items,0,presentation,progress,xp}','250','directory uses corrected real XP');
select is(public.member_statistics()#>>'{items,0,presentation,progress,levelStartXp}','250','level three starts at cumulative 250');
select is(public.member_statistics()#>>'{items,0,presentation,progress,nextLevelXp}','450','next step requires another 200 XP');
select throws_ok($q$select public.admin_save_member_details('b3700000-0000-4000-8000-000000000002',
  (select v from pg_temp.edit_snapshot),
  '{"displayName":"Stale","coins":1,"xp":0,"checkins":0,"genre":"","artist":""}','Stale edit')$q$,'40001',null,'stale save rejected');
reset role;
select is((select count(*)::integer from private.member_edit_audit),1,'only successful correction audited');
select is((select role::text from public.account_profiles where username='edit_target'),'user','edit cannot grant admin');
set local role authenticated;
set local request.jwt.claims='{"sub":"b3700000-0000-4000-8000-000000000002","role":"authenticated"}';
select throws_ok($q$select public.admin_member_details('b3700000-0000-4000-8000-000000000002')$q$,'42501',null,'member cannot use admin details');
select throws_ok($q$select public.admin_save_member_details('b3700000-0000-4000-8000-000000000002','{}','{}','Forged edit')$q$,'42501',null,'member cannot edit wallet');
select * from finish();
rollback;
