# Own room list, editing and deletion (SQL 012)

Review/apply `supabase/migrations/20261214001200_owned_room_management.sql`
after 011. Never rerun `supabase/setup.sql` on an existing project. Room-management
migrations and grants remain manual. The separately requested account-provisioning
operation does not install this migration.

The lobby's **ห้องของฉัน** lists only rooms whose `host_id` is the authenticated
registered account. `my_owned_rooms(page)` accepts no target user ID, returns
only bounded metadata (12 per page), and still finds rooms after their owner
left. The existing room route performs the normal authenticated join on entry.
Empty titles use the original room-code label.

Owners can set a 1–60 character display title and the existing host-only/shared
playback policy. This does not modify room codes, the five-person limit,
canonical playback, membership or waiting queue. No new playback authority is
introduced: a shared setting intentionally uses the existing member-control
policy. Admin role alone does not confer management over another owner's rooms.

Owner-only edit/delete RPCs verify auth.users and lock the room row. A separate
management revision rejects stale edits and stale deletion confirmations. An
internal trigger also versions edits through the existing set_room_control RPC.
There are no new direct client UPDATE/DELETE grants.

Deleting requires an explicit confirmation with an irreversible warning. Room,
membership and dependent queue rows are deleted together; cumulative creation
history from 011 is retained. The app does not claim to delete unrelated
uploaded storage objects. Private `room_changed` invalidations request a fresh
RLS-protected room read on rename, control-policy changes or deletion. Missing
rooms expire membership and unload media, not transient reconnect retention.
Existing heartbeat reads recover when a notification is missed.

Security regression SQL: `supabase/tests/database/owned_rooms_security.test.sql`.
It tests owner isolation, joined-member denials, anonymous denials, validation,
stale edit/deletion conflicts, playback preservation, membership cleanup and
creation-history retention. Hosted SQL/pgTAP and live broadcasts remain
unverified until the project owner installs/tests the migration.

## User-facing language

Normal UI and public error messages use ordinary Thai, not SQL/schema/RPC/role
instructions, environment variable names, backend statuses or internal UUIDs.
The Admin page is **จัดการแอป**; unauthorized users are directed to contact an
administrator, not shown grant SQL. Technical setup/grant instructions belong
in these operator documents. Error classification and all access checks remain.
Official provider/product names and necessary legal attribution are retained.
Malformed profile/settings payloads are rendered as friendly failures instead
of raw validation errors. Failed room reads do not pretend the list is empty.

The username-only account provisioning command uses a service credential only
in the operator process. It does not bypass ordinary username login or the
private admin-role check. The real account creation/login requested in this
session is separate from automated tests; no password or internal alias is
recorded in these docs. The role grant remains a manual operator step.

Local verification: typecheck, lint, production build, **361 unit tests** (28
files) and **98 desktop/mobile Chromium E2E tests** pass. Tests cover old-room
reentry, renaming, shared control settings, pagination, delete cancellation,
confirmed deletion, stale/unauthorized mutations, plain-language errors and
creation-count retention. A two-peer browser regression verifies deletion
invalidates the remaining viewer and removes its iframe. Room list, compact
profile editor and Admin screenshots were reviewed. Provider/database browser
fixtures are local doubles; these do not execute hosted SQL or pgTAP.
