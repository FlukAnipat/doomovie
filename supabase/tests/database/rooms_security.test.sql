-- SQL Editor: run the ENTIRE file as postgres, AFTER setup.sql.
-- Fixtures/metadata are rolled back. This is NOT a physical upload/delete test.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(88);

-- Fixtures exist only in this transaction. No real accounts or service keys.
insert into auth.users(id, role, aud, is_anonymous)
select ('10000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid,
  'authenticated', 'authenticated', false
from generate_series(1,7) n;
create temporary table pg_temp.test_rooms(label text primary key, id uuid, channel_id uuid);
grant select, insert on pg_temp.test_rooms to authenticated;

select ok((select relrowsecurity from pg_class where oid = 'public.rooms'::regclass), 'rooms has RLS');
select ok((select relrowsecurity from pg_class where oid = 'public.room_members'::regclass), 'members has RLS');
select ok((select relrowsecurity from pg_class where oid = 'storage.objects'::regclass), 'storage has RLS');
select ok((select relrowsecurity from pg_class where oid = 'realtime.messages'::regclass), 'Realtime has RLS');
select ok(not has_table_privilege('authenticated','public.rooms','UPDATE'), 'no direct room update grant');
select ok(not has_table_privilege('authenticated','public.room_members','INSERT'), 'cannot self-enroll by table insert');
select ok(not has_function_privilege('anon','public.create_room(text,text)','EXECUTE'), 'anon cannot create a room');
select ok(not has_function_privilege('authenticated','private.commit_room_state(uuid,bigint,text,double precision,jsonb,boolean)','EXECUTE'), 'private command helper is not callable by clients');
select ok(not has_function_privilege('authenticated','private.expire_room_members(uuid)','EXECUTE'), 'private expiry helper is not callable by clients');
select ok(not (select public from storage.buckets where id = 'videos'), 'videos bucket is private');
select is((select file_size_limit from storage.buckets where id = 'videos'), 52428800::bigint, '50 MiB file limit');
select is((select allowed_mime_types from storage.buckets where id = 'videos'), array['video/mp4','video/webm'], 'only mp4/webm MIME');

set local role anon;
select throws_ok('select * from public.rooms', '42501', null, 'unauthenticated clients cannot list rooms');
select throws_ok($q$select public.server_time()$q$, '42501', null, 'clock RPC requires a session');

set local role authenticated;
set local request.jwt.claims = '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated","is_anonymous":false}';
select lives_ok($q$select public.create_room('TST7K2','เจ้าของ')$q$, 'registered Auth user can create');
insert into pg_temp.test_rooms select 'ours', id, channel_id from public.rooms where code = 'TST7K2';
select is((select count(*)::integer from public.rooms), 1, 'host can read own room');
select ok((select host_only_control from public.rooms), 'host-only is default');
select is((select count(*)::integer from public.room_members), 1, 'owner enrolled atomically');
select ok(abs(extract(epoch from public.server_time() - clock_timestamp())) < 1, 'clock RPC is current');
select throws_ok($q$select public.create_room('BAD01','ชื่อ')$q$, '22023', null, 'confusing room code rejected');
select throws_ok($q$select public.create_room('TST7K2','ซ้ำ')$q$, '23505', null, 'code collision is detectable for retry');
select throws_ok($q$update public.rooms set host_id = '10000000-0000-0000-0000-000000000002'$q$, '42501', null, 'even owner cannot directly rewrite ownership');
select lives_ok(format(
  $q$select public.set_room_source(%L, 0, '{"provider":"youtube","ref":"aqz-KE-bpKQ"}')$q$,
  (select id from pg_temp.test_rooms where label = 'ours')
), 'owner can set a valid source via RPC');
select is((select state->>'rev' from public.rooms), '1', 'source change increments revision');
select is((select state->>'by' from public.rooms), '10000000-0000-0000-0000-000000000001', 'actor comes from session');

set local request.jwt.claims = '{"sub":"10000000-0000-0000-0000-000000000007","role":"authenticated"}';
select is((select count(*)::integer from public.rooms), 0, 'outsider cannot enumerate rooms');
select is((select count(*)::integer from public.room_members), 0, 'outsider cannot list members');
select throws_ok(format($q$select public.update_playback(%L,1,'playing',10)$q$,
  (select id from pg_temp.test_rooms where label = 'ours')), '42501', null, 'outsider cannot send playback command');
select ok(not private.can_access_room_topic(
  'room:' || (select channel_id from pg_temp.test_rooms where label = 'ours') || ':chat', 'broadcast', false
), 'outsider cannot join private room channel even knowing topic');
select lives_ok($q$select public.create_room('NTH7K2','คนนอก')$q$, 'outsider can create their own independent room');
insert into pg_temp.test_rooms select 'other', id, channel_id from public.rooms where code = 'NTH7K2';

set local request.jwt.claims = '{"sub":"10000000-0000-0000-0000-000000000002","role":"authenticated"}';
select throws_ok($q$select public.join_room('ZZZ7K2','เพื่อน')$q$, 'P0002', null, 'unknown room fails');
select throws_ok($q$select public.join_room('TST7K2',' ')$q$, '22023', null, 'empty nickname rejected');
select lives_ok($q$select public.join_room('TST7K2','เพื่อน')$q$, 'knowing invite code permits membership');
select lives_ok($q$select public.join_room('TST7K2','เพื่อน')$q$, 'repeated join is idempotent');
select is((select count(*)::integer from public.room_members), 2, 'repeat join does not add seat');
select is((select count(*)::integer from public.rooms), 1, 'member sees only joined room');
select throws_ok(format($q$select public.set_room_control(%L,false)$q$,
  (select id from pg_temp.test_rooms where label = 'ours')), '42501', null, 'guest cannot change room control');
select throws_ok(format($q$select public.update_playback(%L,1,'playing',10)$q$,
  (select id from pg_temp.test_rooms where label = 'ours')), '42501', null, 'guest cannot control host-only room');
select lives_ok(format($q$select public.heartbeat_room(%L,'เพื่อนใหม่',false)$q$,
  (select id from pg_temp.test_rooms where label = 'ours')), 'member updates only own status');
select is((select can_play from public.room_members where user_id = auth.uid()), false, 'canPlay false retained');
select is((select nickname from public.room_members where user_id = auth.uid()), 'เพื่อนใหม่', 'nickname updated');
select ok(private.can_access_room_topic(
  'room:' || (select channel_id from pg_temp.test_rooms where label = 'ours') || ':chat', 'presence', true
), 'member may publish presence');
select ok(private.can_access_room_topic(
  'room:' || (select channel_id from pg_temp.test_rooms where label = 'ours') || ':state', 'broadcast', false
), 'member may receive authoritative state');
select ok(not private.can_access_room_topic(
  'room:' || (select channel_id from pg_temp.test_rooms where label = 'ours') || ':state', 'broadcast', true
), 'member cannot forge authoritative Broadcast');
select ok(not private.can_access_room_topic('room:not-a-uuid:state','broadcast',false), 'malformed channel denies safely');

set local request.jwt.claims = '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated"}';
select lives_ok(format($q$select public.set_room_control(%L,false)$q$,
  (select id from pg_temp.test_rooms where label = 'ours')), 'owner may allow all members control');
set local request.jwt.claims = '{"sub":"10000000-0000-0000-0000-000000000002","role":"authenticated"}';
select is((public.update_playback((select id from pg_temp.test_rooms where label = 'ours'),1,'playing',10)->>'applied')::boolean,
  true, 'guest command accepted after host setting change');
select is((select state->>'rev' from public.rooms), '2', 'server increments shared revision');
select is((select state->>'by' from public.rooms), '10000000-0000-0000-0000-000000000002', 'cannot supply another user as actor');
select is((public.update_playback((select id from pg_temp.test_rooms where label = 'ours'),1,'paused',0)->>'applied')::boolean,
  false, 'stale/duplicate revision returns current state without overwrite');
select is((select state->>'status' from public.rooms), 'playing', 'stale write did not change playback');
select throws_ok(format($q$select public.update_playback(%L,2,'playing',-1)$q$,
  (select id from pg_temp.test_rooms where label = 'ours')), '22023', null, 'negative position rejected');
select throws_ok(format($q$select public.update_playback(%L,2,'playing','Infinity')$q$,
  (select id from pg_temp.test_rooms where label = 'ours')), '22023', null, 'infinite position rejected');
select throws_ok(format($q$select public.set_room_source(%L,2,'{"provider":"external","ref":"https://netflix.com.evil.test/"}')$q$,
  (select id from pg_temp.test_rooms where label = 'ours')), '22023', null, 'external lookalike domain rejected server-side');
select lives_ok(format($q$select public.set_room_source(%L,2,'{"provider":"external","ref":"https://www.netflix.com/title/123"}')$q$,
  (select id from pg_temp.test_rooms where label = 'ours')), 'allowed external source stored');
select is((select state->>'position' from public.rooms), '0', 'source switch resets position');
select is((select state->>'status' from public.rooms), 'paused', 'external never auto-plays');
select throws_ok(format($q$select public.update_playback(%L,3,'playing',0)$q$,
  (select id from pg_temp.test_rooms where label = 'ours')), '22023', null, 'external playback control rejected');

-- Fill all four guest seats. The host has a reserved fifth seat.
set local request.jwt.claims = '{"sub":"10000000-0000-0000-0000-000000000003","role":"authenticated"}';
select lives_ok($q$select public.join_room('TST7K2','สาม')$q$, 'third person joins');
set local request.jwt.claims = '{"sub":"10000000-0000-0000-0000-000000000004","role":"authenticated"}';
select lives_ok($q$select public.join_room('TST7K2','สี่')$q$, 'fourth person joins');
set local request.jwt.claims = '{"sub":"10000000-0000-0000-0000-000000000005","role":"authenticated"}';
select lives_ok($q$select public.join_room('TST7K2','ห้า')$q$, 'fifth person joins');
select is((select count(*)::integer from public.room_members), 5, 'five seats exactly');
set local request.jwt.claims = '{"sub":"10000000-0000-0000-0000-000000000006","role":"authenticated"}';
select throws_ok($q$select public.join_room('TST7K2','หก')$q$, 'P0001', null, 'sixth person cannot join');

-- Real time moves only on this fixture; never change the machine/server clock.
reset role;
update public.room_members set last_seen_at = clock_timestamp() - interval '3 minutes'
where user_id = '10000000-0000-0000-0000-000000000003';
set local role authenticated;
select lives_ok($q$select public.join_room('TST7K2','หก')$q$, 'expired guest releases a seat');
select ok((select channel_id from public.rooms) <> (select channel_id from pg_temp.test_rooms where label = 'ours'), 'expired membership rotates channel id');
select ok(not private.can_access_room_topic(
  'room:' || (select channel_id from pg_temp.test_rooms where label = 'ours') || ':state', 'broadcast', false
), 'old channel topic no longer authorizes');
set local request.jwt.claims = '{"sub":"10000000-0000-0000-0000-000000000003","role":"authenticated"}';
select is((select count(*)::integer from public.rooms), 0, 'expired user loses database access');
select throws_ok(format($q$select public.heartbeat_room(%L,'สาม',true)$q$,
  (select id from pg_temp.test_rooms where label = 'ours')), '42501', null, 'expired user must rejoin, cannot self-renew');

-- Storage SQL tests exercise metadata RLS, not physical file/codec validation.
set local request.jwt.claims = '{"sub":"10000000-0000-0000-0000-000000000001","role":"authenticated"}';
select lives_ok(format($q$insert into storage.objects(bucket_id,name,owner_id) values ('videos',%L,%L)$q$,
  '10000000-0000-0000-0000-000000000001/' || (select id from pg_temp.test_rooms where label = 'ours') || '/fixture.mp4',
  '10000000-0000-0000-0000-000000000001'
), 'member may upload own room path');
select throws_ok(format($q$insert into storage.objects(bucket_id,name,owner_id) values ('videos',%L,%L)$q$,
  '10000000-0000-0000-0000-000000000002/' || (select id from pg_temp.test_rooms where label = 'ours') || '/spoof.mp4',
  '10000000-0000-0000-0000-000000000001'
), '42501', null, 'uploading to another user folder denied');
select throws_ok(format($q$insert into storage.objects(bucket_id,name,owner_id) values ('videos',%L,%L)$q$,
  '10000000-0000-0000-0000-000000000001/' || (select id from pg_temp.test_rooms where label = 'other') || '/outsider.mp4',
  '10000000-0000-0000-0000-000000000001'
), '42501', null, 'upload into unjoined room denied');
select throws_ok($q$insert into storage.objects(bucket_id,name,owner_id) values ('videos','../bad.mp4','10000000-0000-0000-0000-000000000001')$q$,
  '42501', null, 'malformed path denied');
set local request.jwt.claims = '{"sub":"10000000-0000-0000-0000-000000000002","role":"authenticated"}';
select is((select count(*)::integer from storage.objects where bucket_id = 'videos'), 1, 'member can read room video metadata for signed URL');
select ok(exists (
  select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
    and policyname = 'upload owners delete their files' and cmd = 'DELETE'
), 'owner-only delete policy is installed (physical deletion uses Storage API)');
select ok(not exists (
  select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects'
    and cmd = 'UPDATE'
), 'no overwrite policy in this new-project schema');
set local request.jwt.claims = '{"sub":"10000000-0000-0000-0000-000000000007","role":"authenticated"}';
select is((select count(*)::integer from storage.objects where bucket_id = 'videos'), 0, 'other room cannot read video metadata');

set local request.jwt.claims = '{"sub":"10000000-0000-0000-0000-000000000002","role":"authenticated"}';
select lives_ok(format($q$select public.leave_room(%L)$q$,
  (select id from pg_temp.test_rooms where label = 'ours')), 'member can leave');
select is((select count(*)::integer from public.rooms), 0, 'left member cannot read room');
select ok(not private.can_access_room_topic(
  'room:' || (select channel_id from pg_temp.test_rooms where label = 'ours') || ':chat', 'presence', true
), 'left member cannot publish presence');
select throws_ok($q$insert into public.room_members(room_id,user_id,nickname) values (gen_random_uuid(),auth.uid(),'spoof')$q$,
  '42501', null, 'cannot bypass join RPC to enroll');

reset role;
select ok(private.is_valid_source('{"provider":"youtube","ref":"aqz-KE-bpKQ"}'), 'valid YouTube ID');
select ok(not private.is_valid_source('{"provider":"youtube","ref":"https://youtube.com/watch?v=aqz-KE-bpKQ"}'), 'database stores ID, not YouTube URL');
select ok(not private.is_valid_source('{"provider":"external","ref":"https://user:secret@netflix.com/"}'), 'credentials rejected');
select ok(not private.is_valid_source('{"provider":"html5","ref":"javascript:alert(1)"}'), 'script source rejected');
select ok(not private.is_valid_source('{"provider":"html5","ref":"http://example.com/clip.mp4"}'), 'plain HTTP media rejected');
select ok(not private.is_valid_source('{"provider":"html5","ref":"https://cdn.example/clip.mp4","title":123}'), 'title must be text');
select ok(not private.is_valid_source('{"provider":"youtube","ref":"aqz-KE-bpKQ","unexpected":true}'), 'unknown source keys rejected');
select is(private.video_room_id('garbage'), null::uuid, 'malformed storage path never throws');

-- A failed assertion must also fail in SQL Editor (not just produce "not ok").
select * from finish(true);
rollback;
