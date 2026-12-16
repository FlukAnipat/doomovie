begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(10);
insert into auth.users(id,role,aud,is_anonymous,raw_user_meta_data) values
('b3400000-0000-4000-8000-000000000001','authenticated','authenticated',false,'{"username":"stats_detail_one"}'),
('b3400000-0000-4000-8000-000000000002','authenticated','authenticated',false,'{"username":"stats_detail_two"}');
update private.feature_access set locked=false where key in ('leaderboard','app_time');
insert into private.account_usage(user_id,seconds,genre,artist) values
('b3400000-0000-4000-8000-000000000001',9000,'Rock','Explicit Artist'),
('b3400000-0000-4000-8000-000000000002',100,'','');
insert into private.daily_music_events values
('b3400000-0000-4000-8000-000000000001','2026-12-14','listen','abcdefghijk'),
('b3400000-0000-4000-8000-000000000001','2026-12-15','listen','abcdefghijk'),
('b3400000-0000-4000-8000-000000000001','2026-12-15','listen','lmnopqrstuv'),
('b3400000-0000-4000-8000-000000000001','2026-12-16','enqueue','lmnopqrstuv');
insert into private.account_music_titles values
('b3400000-0000-4000-8000-000000000001','abcdefghijk','Known Song');
set local role authenticated;
set local request.jwt.claims='{"sub":"b3400000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(public.member_statistics()#>>'{items,0,displayName}','stats_detail_one','members sorted by visible app time');
select is(public.member_statistics()#>>'{items,0,songs}','3','enqueue is excluded from completed activity');
select is(public.member_statistics()#>>'{items,0,topSong,videoId}','abcdefghijk','most completed video computed automatically');
select is(public.member_statistics()#>>'{items,0,topSong,days}','2','frequency means distinct completed days');
select is(public.member_statistics()#>>'{items,0,topSong,title}','Known Song','completion label is displayed without provider scraping');
select is(public.member_statistics()#>>'{preferences,artist}','Explicit Artist','artist remains explicit, never inferred');
select ok(position('b3400000-' in (public.member_statistics()->'items')::text)=0,'public aggregate contains no account UUIDs');
set local request.jwt.claims='{"sub":"b3400000-0000-4000-8000-000000000002","role":"authenticated"}';
select is(public.member_statistics()#>>'{preferences,artist}','','another user receives only their own editable preferences');
select throws_ok($q$select public.member_statistics(-1)$q$,'22023',null,'negative page offset rejected');
reset role;
update private.feature_access set locked=true where key='leaderboard';
set local role authenticated;
select throws_ok($q$select public.member_statistics()$q$,'42501',null,'locked statistics remain inaccessible through the RPC');
select * from finish();
rollback;
