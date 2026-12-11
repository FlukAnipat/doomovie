# Step 3 — Database foundation (completed)

## Current status

The user reports **`setup.sql` executed successfully** in hosted SQL Editor.
The original pgTAP run reported **1 failure out of 88**. The diagnostic rerun
identified assertion 30: the successful-create fixture used `OTH7K2`, containing
the deliberately forbidden letter `O`. That input correctly raised `22023`.
Both creation and lookup now use `NTH7K2`; no schema, validation or RLS rules were
relaxed.
The next rerun reported `42P01: relation "test_rooms" does not exist`, without
statement context. The test harness now qualifies all references as
`pg_temp.test_rooms` and executes fixture creation/use sequentially inside one
server-side `DO` command. No permanent fixture table was added.
The user subsequently confirmed that this diagnostic suite ran successfully and
generated `src/lib/supabase/database.types.ts` using the explicitly selected hosted
project. The inspected file contains both application tables and all eight RPCs.
Only the generator's incorrect "local" provenance comment was corrected; generated
table/function definitions were not manually changed.
The user chose hosted copy/paste rather than local Docker. The agent has not
opened a hosted connection, read secrets or changed `.env`.

The user subsequently confirmed Anonymous Sign-Ins enabled and public Realtime
access disabled. Step 3 is complete based on the user-executed hosted checks and
the locally verified generated types/tooling. Step 4 has not started.
No Admin role/catalog is included.

## Copy/paste setup — new project only

1. Select the correct **new/test** Supabase project. Do not run on an unrelated
   existing database. If creating a project: Dashboard → New project, choose your
   organization, project name and region; keep its database password private.
2. Open **SQL Editor → New query**, using the `postgres` role.
3. Copy **all of `supabase/setup.sql`**, including `begin` and `commit`, and Run.
   The file contains no credentials and does not require editing user IDs/keys.
   It creates the tables, functions, policies and private `videos` bucket.
4. Run once only. It deliberately does not DROP or overwrite existing tables or
   buckets. If it reports an existing object, stop and share the error, not keys.
   On an error, run `ROLLBACK;` if the editor session remains in a transaction.
5. Create another query and run the **entire**
   `supabase/diagnostics/rooms_security.sql` as `postgres`.
   It plans 88 assertions, uses temporary/fake accounts and metadata, and rolls
   everything back on success. A failed assertion stops immediately with its
   TAP number/name and available pgTAP diagnostics in the SQL error message.
   If a failed run leaves the session aborted (`25P02`), run `ROLLBACK;` separately.
   SQL Editor may display only the final command; absence of an error means the
   whole script reached its rollback. CLI pgTAP provides the full TAP report.

### Diagnosing the reported single failure

Do **not** rerun `setup.sql`, disable RLS or skip the failing test.
Copy the newly regenerated `supabase/diagnostics/rooms_security.sql`
into a fresh SQL Editor query and run as `postgres`. Send the complete error text,
without credentials. For `is()`/`throws_ok()` failures, pgTAP includes actual and
expected values/SQLSTATEs; `ok()` provides its assertion number and description.

The diagnostic file is generated from the canonical
`supabase/tests/database/rooms_security.test.sql`. It wraps all 88 assertions with
a **temporary, security-invoker** helper, not a security-definer helper. Claims,
role changes and RLS checks keep their original semantics. Fixture references
are explicitly schema-qualified. No permanent
application functions/policies are added, and the helper/fixtures disappear with
transaction rollback (including an error followed by rollback).

The generated file runs each command through dynamic `EXECUTE` within a single
`DO` block, so fixture-dependent statements are parsed after fixture creation in
the same server invocation. It does not rely on separate SQL Editor requests
sharing a temporary table or prepared statement context. An inner exception block
deliberately rolls back on success using a private `DX001` sentinel, caught only
after the suite marks itself complete. Real SQL/TAP errors propagate; they are not
converted into successful results. The outer `BEGIN`/`ROLLBACK` remains as a second
cleanup boundary. No `SECURITY DEFINER` wrapper is used to run the assertions.

```sh
pnpm db:test:editor
pnpm db:test:editor:check
```

Generator tests check quoting/comments, plan counts, transaction boundaries,
role preservation, valid successful-create fixtures and output consistency. They do not execute the SQL helper
or replace a real hosted rerun.

After adding diagnostics, `pnpm check` passed again: typecheck, zero-warning lint,
58 unit tests across 5 files, and production build. `pnpm format:check` and
`pnpm db:test:editor:check` also passed. The original 88 SQL assertions remain
preserved in count and purpose. The hosted failure was subsequently traced to the
invalid `OTH7K2` success fixture and corrected to `NTH7K2`. Local checks do not
replace the required hosted SQL rerun.

After correcting the fixture, `pnpm check` passed with 59 unit tests, typecheck,
zero-warning lint and build. Formatting and diagnostic-source consistency also
passed. The added regression test validates successful SQL fixture codes and
keeps creation/lookup codes aligned without weakening the invalid-code test.

After the `42P01` harness correction, `pnpm check` passed with 61 unit tests,
typecheck, zero-warning lint and build; formatting and regenerated diagnostic SQL
consistency passed too. Unit cases cover sequential fixture execution in one
invoker-only `DO`, successful-run rollback, propagation of non-sentinel errors,
and collision-safe nested dollar quotes. The user later reported a successful
hosted rerun; no independent agent WebSocket/physical Storage test is implied.

Do not copy individual middle sections or remove the final rollback from tests.
Tests do not create real video files and do not test physical upload/delete,
signed-URL HTTP access, or browser WebSocket authorization. Those still require
integration checks when the clients are implemented.

## Platform settings outside SQL migrations

These settings configure Supabase services, not application tables:

1. **Authentication → Sign In / Providers → Anonymous Sign-Ins → Enable**.
   Official shortcut: https://supabase.com/dashboard/project/_/auth/providers
   Anonymous users still have the `authenticated` database role.
2. **Realtime Settings → Allow public access to channels → OFF**.
   Official shortcut: https://supabase.com/dashboard/project/_/realtime/settings
   Hosted setup must verify this before exposing the app.
3. Set JWT lifetime to 600 seconds in Auth settings if supported by the project,
   retaining refresh-token rotation. Realtime permissions cache per connection;
   JWT expiry alone is not instant revocation.
4. Keep Storage private; SQL configures `videos`, its two MIME types and
   52,428,800-byte (50 MiB) limit. The project's global limit can be lower, never
   higher than its plan permits. Do not make the bucket public.
5. Before production: enable CAPTCHA/Turnstile for anonymous sign-ins, add abuse
   limits, and define cleanup of abandoned anonymous accounts/files (Step 10/12).

No service-role/secret key belongs in `NEXT_PUBLIC_*`. Use the existing
publishable key. Do not send database passwords, session JWTs, PATs or secret keys
in chat. Clearing anonymous browser credentials loses that user's owner identity;
this step does not add account recovery or automatic ownership transfer.

## Schema/security design

- `rooms`: UUID, unique unambiguous 6–8 character code, immutable-by-client
  `host_id`, default host-only control, fixed capacity 5, rotating `channel_id`,
  canonical JSON state and timestamps.
- `room_members`: `(room_id,user_id)` key, nickname, `can_play`, join/heartbeat and
  leave timestamps. Database membership is separate from advisory Presence.
- `rooms.state.source`: single authoritative Source, replacing `video_url` and
  `video_kind` from the original HTML5-only schema. Empty room uses `source:null`,
  paused at position 0. Sources are direct HTTPS/storage paths, YouTube IDs or
  Netflix outbound URLs. Signed URLs are never persisted as room sources.
- RLS is enabled on every application table. Members may read only their rooms
  and non-left membership records. No unauthenticated table reads and no direct
  authenticated INSERT/UPDATE/DELETE: writes go through explicit checked RPCs.
- Every security-definer function pins an empty search path, qualifies relations,
  uses `auth.uid()` and has explicit EXECUTE revocation/grants.
- Room owners cannot be changed through public RPCs. Guests cannot edit settings.
  `host_only_control=false` permits only current members, not any signed-in user.
- Joining locks the room row, is idempotent per user and cannot overfill capacity.
  One of five seats is reserved for the owner even offline. Guests expire after
  2 minutes without a heartbeat; Step 5 should heartbeat about every 30 seconds,
  then rejoin after background suspension/expiry. Multiple tabs of the same
  anonymous identity share a seat. No client timer determines authorization.
- Expired/left membership rotates `channel_id`. Clients refresh that field through
  RLS-protected room updates, recreate private channels and reread canonical state.
  `public.rooms` is added to `supabase_realtime` for this lifecycle notification.
  This requires integration in Step 5; do not claim membership revocation is fully
  handled by the current mock UI.

## RPC contracts

| Function                                                | Permission / behavior                                                                                                             |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `server_time()`                                         | Authenticated clock timestamp for offset samples                                                                                  |
| `create_room(code,nickname)`                            | Owner identity from session; room and owner member created atomically; collision raises `23505` for Route Handler retry in Step 4 |
| `join_room(code,nickname)`                              | Invite-code admission with row-locked capacity check; no public room listing                                                      |
| `heartbeat_room(room_id,nickname,can_play)`             | Current user only; expired users must rejoin                                                                                      |
| `leave_room(room_id)`                                   | Current user only; rotates channel on successful leave                                                                            |
| `set_room_control(room_id,host_only)`                   | Current room owner only                                                                                                           |
| `set_room_source(room_id,expected_rev,source)`          | Authorized controller; resets paused/0, validates source and uploaded room path                                                   |
| `update_playback(room_id,expected_rev,status,position)` | Authorized controller; rejects empty/external playback; server sets actor, anchor and incrementing revision                       |

Playback RPCs return `{applied:boolean,state:...}`. Stale/duplicate expected
revisions return `applied:false` without overwriting newer state. Commands are
persisted atomically rather than trusting debounced arbitrary room-row patches.
The pure capability-driven sync engine, clock sampling and client controls remain
Step 6/7; no engine/provider adapter was built in this step.

The SQL source guards are defense-in-depth, not a replacement for Step 9's pure
URL parser, browser metadata/codec checking or rights confirmation.

## Realtime separation

Private topics:

- `room:{channel_id}:chat`: current members can receive/send Broadcast and Presence.
  Payload identities here are untrusted/advisory; never authorize playback from them.
- `room:{channel_id}:state`: current members receive Broadcast only. Clients cannot
  publish authoritative state. A database trigger sends `sync_state` after an
  accepted canonical state update.

Both channels must use `config.private=true`, authenticated Realtime auth and
validated inbound payloads in Step 5. A public topic of the same name is a
different channel and must never be used by the app.

Realtime RLS is already enabled on managed `realtime.messages`; the migration adds
policies, not ALTER TABLE or objects inside the managed schema. Permissions cache
until join/token refresh. Channel rotation prevents subsequent canonical state
from being published to old topics; this still needs real reconnect/race testing.
Database Broadcast needs Realtime's daily partitions, normally initialized by a
connected client. State persists even if no listener exists; late/reconnected
clients must read it from the database rather than relying on delivery/replay.

Public-channel disabling is a platform setting, not a guessed SQL modification of
Supabase-managed schemas. The documented Management API alternative is
`PATCH /v1/projects/{ref}/config/realtime` with `{private_only:true}` and a server-side
PAT; it was not called automatically.

## Storage

`videos` is private and allows only MP4/WebM up to 50 MiB.
Object names: `{user_id}/{room_id}/{safe_filename.mp4|webm}`.

- Insert requires membership, a valid path and both owner ID and first folder
  equal to the current user.
- Select permits room members or the upload owner. Owners retain read/delete
  access to their own uploads after leaving, for cleanup.
- Delete policy is owner-only; no UPDATE/upsert policy.
- Real file operations must use the Storage API, never SQL metadata deletion.
  Only rollback-only test fixtures insert metadata in the SQL tests.
- Members can request individual signed URLs under RLS. A signed URL is a bearer
  credential valid until its expiry, including after membership removal. Step 9
  must use bounded TTL/renewal and avoid sharing URLs in state/chat.

MIME/size settings are enforced by Storage uploads. SQL tests inspect configuration
and exercise metadata RLS; they are not evidence of physical MIME/codec checking.

## CLI/types and migration history

Supabase CLI 3.6.0 is an exact dev dependency. It generated `config.jsonc`, the
current stable config format; no experimental stack migration was enabled. Local
config enables anonymous auth and uses Postgres 17; it does not change hosted
settings.

If pnpm is unavailable, prefix commands with
`npm exec --yes --package=pnpm@12.29.0 --`.

```sh
pnpm db:sql
pnpm db:sql:check
```

After hosted schema/tests pass, authenticate **in your terminal** with the CLI
and explicitly request types from that project:

```sh
pnpm exec supabase login
pnpm db:types --project-ref=YOUR_20_CHARACTER_PROJECT_REF
```

The project ref is public, not the publishable key. Alternatively download
generated TypeScript types from the project's API settings and save as
`src/lib/supabase/database.types.ts`. Do not hand-author a fake generated file.
The script defaults to local only; it never infers a hosted target from `.env`,
and replaces an existing types file only after successful generation/formatting.

**Important:** SQL Editor does not record CLI migration history. Before a later
`db push`, confirm all three files were applied exactly and baseline only these
versions (this command was not executed):

```sh
pnpm exec supabase migration repair 20261211000100 20261211000200 20261211000300 --status applied --remote=YOUR_PROJECT_REF
```

Do not mark a failed/partial setup as applied. Future changes must be new
migrations, not edits to already-applied files.

Local alternative, once Docker Linux engine is running:

```sh
pnpm db:start
pnpm db:migrate
pnpm db:lint
pnpm db:test
pnpm db:types
```

No database reset, forced container removal or automatic remote mutation was run.

## References checked

- https://supabase.com/docs/guides/auth/auth-anonymous
- https://supabase.com/docs/guides/database/functions
- https://supabase.com/docs/guides/api/securing-your-api
- https://supabase.com/docs/guides/realtime/authorization
- https://supabase.com/docs/guides/realtime/broadcast
- https://supabase.com/docs/guides/storage/buckets/creating-buckets
- https://supabase.com/docs/guides/storage/security/access-control
- https://supabase.com/docs/guides/storage/schema/design
- https://supabase.com/docs/guides/local-development/cli/config
- https://supabase.com/docs/guides/database/testing
- https://supabase.com/docs/guides/database/extensions/pgtap
- https://supabase.com/docs/guides/api/generating-types
- https://pgtap.org/documentation.html (`finish(true)` failure behavior)
- https://www.postgresql.org/docs/17/plpgsql-statements.html (dynamic `EXECUTE`)
- https://www.postgresql.org/docs/17/plpgsql-control-structures.html (exception rollback)
- https://www.postgresql.org/docs/17/sql-set-role.html (invoker-only role switching)
- Installed CLI `gen types`, `migration up`, `migration repair`, `db lint` help.

## Verification status

SQL setup and the corrected 88-assertion diagnostic suite succeeded according to
the user. Actual hosted-generated types are present and inspected. Live physical
Storage/WebSocket integration tests remain later-step work. The user confirmed
Anonymous Sign-Ins enabled and public Realtime channels disabled; these platform
settings were not independently queried by the agent.
The Vitest delivery checks only verify that the SQL bundle matches its source
migrations and that its test plan count is consistent. They do not execute SQL
or prove RLS correctness.

Application/tool checks executed successfully:

- `pnpm typecheck`
- `pnpm lint` (zero warnings)
- `pnpm test` (63 unit/type-contract tests in 5 files; **not** the 88 hosted SQL assertions)
- `pnpm build`
- `pnpm db:sql:check` (bundle/source consistency only)
- `pnpm format:check`

Step 3 is ready for its conventional completion commit. The UI remains a demo;
actual browser authentication and room lifecycle are Step 4, and actual channel
lifecycle/integration is Step 5. Do not proceed until the user requests the next step.

Final local check after hosted types arrived: typecheck, zero-warning lint, all
63 unit/type-contract tests and build passed. Prettier and diagnostic/source
consistency passed too. Supabase CLI `.temp`/`.branches` state is excluded from
format/lint; no CLI credentials or local state should be committed.
