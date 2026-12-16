begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(8);
select is((select count(*)::integer from private.cosmetic_items where code in (
  'color_rose','color_amber','color_coral','color_ice','color_emerald','color_midnight','color_sunset','color_aurora',
  'frame_aurora','frame_sunset','frame_ruby','frame_frost','frame_royal','frame_ember','frame_celestial','frame_prism',
  'effect_aurora','effect_ripple','effect_frost','effect_ember','effect_starlight','effect_prism','effect_royal','effect_celestial')),24,'24 new products installed');
select throws_ok($q$insert into private.cosmetic_items(code,name,kind,style,price) values('bad_css','Bad','frame','arbitrary-css',1)$q$,'23514',null,'unknown CSS style rejected');
insert into auth.users(id,role,aud,is_anonymous,raw_user_meta_data) values
('b3800000-0000-4000-8000-000000000001','authenticated','authenticated',false,'{"username":"cosmetic_buyer"}');
insert into private.reward_wallets(user_id,xp,coins) values('b3800000-0000-4000-8000-000000000001',10000,2000);
update private.feature_access set locked=false where key in ('shop','inventory');
set local role authenticated;
set local request.jwt.claims='{"sub":"b3800000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok($q$select public.equip_cosmetic('frame','frame_royal')$q$,'42501',null,'cannot equip an unowned new frame');
select lives_ok($q$select public.buy_cosmetic('frame_royal',0)$q$,'new frame can be bought through normal authorization');
select is(public.my_rewards()->>'coins','1600','normal purchase deducts the configured price');
select lives_ok($q$select public.equip_cosmetic('frame','frame_royal')$q$,'owned new frame can be equipped');
select is(public.my_rewards()#>>'{equipped,frame}','frame_royal','equipped value comes from protected wallet');
reset role;
select is((select count(*)::integer from private.cosmetic_inventory where user_id='b3800000-0000-4000-8000-000000000001' and item_code='frame_royal'),1,'ownership recorded once');
select * from finish();
rollback;
