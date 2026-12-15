begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select plan(5);
insert into auth.users(id,role,aud,is_anonymous,raw_user_meta_data) values
('b3100000-0000-4000-8000-000000000001','authenticated','authenticated',false,'{"username":"screen_constraint_admin"}');
update public.account_profiles set role='admin' where username='screen_constraint_admin';
update private.source_access set locked=true,revision=7 where key='youtube';
delete from private.source_access where key='screen';
select throws_ok($q$insert into private.source_access(key,locked) values('unknown_source',false)$q$,
  '23514',null,'repair retains the source whitelist');
set local role authenticated;
set local request.jwt.claims='{"sub":"b3100000-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok($q$select public.restore_screen_policy()$q$,'restore accepts screen after whitelist repair');
select is(public.my_source_access()->>'screen','false','restored screen still starts locked');
select is((select v->>'revision' from jsonb_array_elements(public.admin_source_access()) v where v->>'key'='youtube'),
  '7','other policy revisions are unchanged');
select is((select v->>'available' from jsonb_array_elements(public.admin_source_access()) v where v->>'key'='screen'),
  'true','installed screen implementation is reported as available');
select * from finish();
rollback;
