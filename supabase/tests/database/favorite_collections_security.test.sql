begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(8);
insert into auth.users(id,role,aud,is_anonymous,raw_user_meta_data) values
('b2900000-0000-4000-8000-000000000001','authenticated','authenticated',false,'{"username":"collections_one"}'),
('b2900000-0000-4000-8000-000000000002','authenticated','authenticated',false,'{"username":"collections_two"}');
create temporary table pg_temp.collection(id uuid);
grant select,insert on pg_temp.collection to authenticated;
select ok(not has_table_privilege('authenticated','private.favorite_collection_videos','SELECT'),'collection membership is private');
set local role authenticated;
set local request.jwt.claims='{"sub":"b2900000-0000-4000-8000-000000000001","role":"authenticated"}';
select public.create_favorite_collection('Rock');
select public.create_favorite_collection(' rock ');
select is(jsonb_array_length(public.my_video_favorites()->'collections'),1,'case-insensitive name save is idempotent');
insert into pg_temp.collection select (public.my_video_favorites()#>>'{collections,0,id}')::uuid;
select public.set_favorite_collection_video((select id from pg_temp.collection),'abcdefghijk','Song','Artist',true);
select is(jsonb_array_length(public.my_video_favorites()->'items'),1,'choosing a category also bookmarks the video');
select public.set_favorite_collection_video((select id from pg_temp.collection),'abcdefghijk','Song','Artist',true);
select is(jsonb_array_length(public.my_video_favorites()->'members'),1,'repeated selection cannot duplicate category membership');
set local request.jwt.claims='{"sub":"b2900000-0000-4000-8000-000000000002","role":"authenticated"}';
select is(jsonb_array_length(public.my_video_favorites()->'collections'),0,'another account cannot enumerate categories');
select throws_ok($q$select public.set_favorite_collection_video((select id from pg_temp.collection),'abcdefghijk','Song','Artist',true)$q$,'42501',null,'foreign collection IDs rejected');
set local request.jwt.claims='{"sub":"b2900000-0000-4000-8000-000000000001","role":"authenticated"}';
select public.set_video_favorite('abcdefghijk','Song','Artist',false);
select is(jsonb_array_length(public.my_video_favorites()->'members'),0,'unheart cascades all category membership');
select is(jsonb_array_length(public.my_video_favorites()->'collections'),1,'unheart does not delete category');
select * from finish();
rollback;
