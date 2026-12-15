begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(4);
insert into auth.users(id,role,aud,is_anonymous,raw_user_meta_data) values
('b2600000-0000-4000-8000-000000000001','authenticated','authenticated',false,'{"username":"source_roundtrip"}');
update public.account_profiles set role='admin' where username='source_roundtrip';
update private.source_access set locked=false,revision=0 where key='youtube';
delete from private.source_access where key='screen';
set local role authenticated;
set local request.jwt.claims='{"sub":"b2600000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(public.my_source_access()->>'youtube','true','unlocked YouTube is readable independently');
select is(public.my_source_access()->>'screen','false','missing optional policy is false, not missing from payload');
select public.save_admin_source_access('youtube',0,true);
select is(public.my_source_access()->>'youtube','false','admin lock reaches member-facing read');
select public.save_admin_source_access('youtube',1,false);
select is(public.my_source_access()->>'youtube','true','admin unlock reaches member-facing read');
select * from finish();
rollback;
