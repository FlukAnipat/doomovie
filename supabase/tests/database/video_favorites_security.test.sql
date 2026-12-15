begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(7);
insert into auth.users(id,role,aud,is_anonymous,raw_user_meta_data) values
('b2200000-0000-4000-8000-000000000001','authenticated','authenticated',false,'{"username":"favorite_one"}'),
('b2200000-0000-4000-8000-000000000002','authenticated','authenticated',false,'{"username":"favorite_two"}');
select ok(not has_table_privilege('authenticated','private.video_favorites','SELECT'),'favorites private from table API');
set local role authenticated;
set local request.jwt.claims='{"sub":"b2200000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(jsonb_array_length(public.set_video_favorite('abcdefghijk','Song','Artist',true)->'items'),1,'favorite is persisted');
select is(jsonb_array_length(public.set_video_favorite('abcdefghijk','Song','Artist',true)->'items'),1,'repeated save never duplicates');
select throws_ok($q$select public.set_video_favorite('https://bad','Song','Artist',true)$q$,'22023',null,'malformed video rejected');
set local request.jwt.claims='{"sub":"b2200000-0000-4000-8000-000000000002","role":"authenticated"}';
select is(jsonb_array_length(public.my_video_favorites()->'items'),0,'other identity has no access to favorites');
set local request.jwt.claims='{"sub":"b2200000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(jsonb_array_length(public.set_video_favorite('abcdefghijk','Song','Artist',false)->'items'),0,'unfavorite deletes saved entry');
select is(public.my_rewards()->>'coins','0','bookmarking grants no incentives');
select * from finish();
rollback;
