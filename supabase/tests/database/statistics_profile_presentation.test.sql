begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(14);
insert into auth.users(id,role,aud,is_anonymous,raw_user_meta_data) values
('b3500000-0000-4000-8000-000000000001','authenticated','authenticated',false,'{"username":"stats_style_one"}'),
('b3500000-0000-4000-8000-000000000002','authenticated','authenticated',false,'{"username":"stats_style_two"}'),
('b3500000-0000-4000-8000-000000000003','authenticated','authenticated',true,'{}');
update private.feature_access set locked=false where key='leaderboard';
update public.account_profiles set avatar_path=id::text||'/avatar.webp'
  where id='b3500000-0000-4000-8000-000000000001';
insert into private.account_usage(user_id,seconds) values
('b3500000-0000-4000-8000-000000000001',1000),
('b3500000-0000-4000-8000-000000000002',100);
insert into private.reward_wallets(user_id,xp,coins,color,frame,effect) values
('b3500000-0000-4000-8000-000000000001',1000,999,'color_mint','frame_gold','effect_glow'),
('b3500000-0000-4000-8000-000000000002',0,0,null,'frame_gold',null);
insert into private.cosmetic_inventory(user_id,item_code) values
('b3500000-0000-4000-8000-000000000001','color_mint'),
('b3500000-0000-4000-8000-000000000001','frame_gold'),
('b3500000-0000-4000-8000-000000000001','effect_glow');
select ok(not has_function_privilege('anon','private.may_read_statistics_avatar(text)','EXECUTE'),'anonymous role cannot invoke avatar reader');
set local role authenticated;
set local request.jwt.claims='{"sub":"b3500000-0000-4000-8000-000000000002","role":"authenticated"}';
select is(public.member_statistics()#>>'{items,0,presentation,avatarPath}','b3500000-0000-4000-8000-000000000001/avatar.webp','only canonical stored avatar path shared');
select is(public.member_statistics()#>>'{items,0,presentation,color}','mint','equipped owned color shared');
select is(public.member_statistics()#>>'{items,0,presentation,frame}','gold','equipped owned frame shared');
select is(public.member_statistics()#>>'{items,0,presentation,effect}','glow','equipped owned effect shared');
select is(public.member_statistics()#>>'{items,0,presentation,level}','6','public level computed from protected progression');
select ok(not ((public.member_statistics()#>'{items,0,presentation}') ?| array['coins','xp','role','email','userId']),'no private wallet or authorization fields shared');
select is(public.member_statistics()#>>'{items,1,presentation,frame}',null,'unowned equipped code never fabricates a frame');
select ok(private.may_read_statistics_avatar('b3500000-0000-4000-8000-000000000001/avatar.webp'),'authorized statistics reader may sign another listed profile photo');
select ok(not private.may_read_statistics_avatar('b3500000-0000-4000-8000-000000000001/other.webp'),'unrelated private files remain inaccessible');
reset role;
update private.feature_access set locked=true where key='leaderboard';
set local role authenticated;
select ok(not private.may_read_statistics_avatar('b3500000-0000-4000-8000-000000000001/avatar.webp'),'lock prevents new statistics avatar access');
select throws_ok($q$select public.member_statistics()$q$,'42501',null,'locked statistics cannot leak presentation');
set local request.jwt.claims='{"sub":"b3500000-0000-4000-8000-000000000003","role":"authenticated","is_anonymous":true}';
select ok(not private.may_read_statistics_avatar('b3500000-0000-4000-8000-000000000001/avatar.webp'),'anonymous auth identities cannot sign photos');
select throws_ok($q$select public.member_statistics()$q$,'42501',null,'anonymous auth identities cannot read statistics');
select * from finish();
rollback;
