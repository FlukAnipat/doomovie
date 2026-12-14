begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(10);
insert into auth.users(id,role,aud,is_anonymous)
values ('b0000000-0000-4000-8000-000000000001','authenticated','authenticated',false),
       ('b0000000-0000-4000-8000-000000000002','authenticated','authenticated',false),
       ('b0000000-0000-4000-8000-000000000003','authenticated','authenticated',true);
select ok(not has_table_privilege('authenticated','private.room_creation_history','SELECT'),'history is private');
select ok(not has_table_privilege('authenticated','private.room_creation_history','INSERT'),'clients cannot mint creation history');
select ok(not has_function_privilege('anon','public.my_room_creation_count()','EXECUTE'),'anonymous API cannot read counts');
set local role authenticated;
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(public.my_room_creation_count(),0::bigint,'new account starts at zero');
select public.create_room('HST7K2','history owner');
select is(public.my_room_creation_count(),1::bigint,'successful creation increments');
select throws_ok($q$select public.create_room('HST7K2','duplicate')$q$,'23505',null,'failed creation rolls back');
select is(public.my_room_creation_count(),1::bigint,'failed creation never increments');
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000002","role":"authenticated"}';
select public.join_room('HST7K2','history guest');
select is(public.my_room_creation_count(),0::bigint,'joining does not count as creating');
reset role;
delete from public.rooms where code='HST7K2';
set local role authenticated;
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(public.my_room_creation_count(),1::bigint,'deleted room remains in cumulative count');
set local request.jwt.claims = '{"sub":"b0000000-0000-4000-8000-000000000003","role":"authenticated"}';
select throws_ok($q$select public.my_room_creation_count()$q$,'42501',null,'anonymous identity denied');
select * from finish();
rollback;
