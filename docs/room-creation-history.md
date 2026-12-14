# Account room creation count (SQL 011)

The room header has no standalone back arrow. The doomovie brand links directly
to `/lobby` for signed-in room, lobby and Admin pages. The duplicate room-selection
item was removed from the profile dropdown; the logo is the primary return path.
Public/login pages retain the brand's public `/` destination.

The lobby displays the current authenticated account's cumulative created-room
count, read from `my_room_creation_count()`. The RPC accepts no target user ID
and checks registered membership in `auth.users`; a different account cannot
query someone else's count. Client storage, profile fields and room joins never
increment it.

The separate **ห้องของฉัน** list (migration 012) contains surviving rooms that
can be reentered/edited/deleted. Its size is deliberately not the lifetime
creation count; deleting one of these rooms does not reduce the cumulative stat.
See `docs/owned-rooms.md`.

Review/apply `supabase/migrations/20261214001100_room_creation_history.sql`
**after 010** on existing projects. Do not rerun `supabase/setup.sql`. The
private append-only attribution ledger contains only room UUID and creator
user UUID. The insert trigger runs in the room creation transaction: failed
creation rolls back, UUID deduplication prevents double counting, and deleting
a room does not lower the cumulative count. Deleting the account removes its
ledger rows.

Migration backfills **surviving rooms only**, attributed to their recorded host.
Rooms deleted before this migration cannot be reconstructed; no all-time
historical accuracy is claimed for those missing records. New creation events
are tracked from installation onward. The UI says it counts recorded data.

Missing SQL/read failures show an honest unavailable state with retry, never a
fabricated zero; creation/joining remain available. A real zero is displayed
only after a successful validated server result.

Security SQL tests: `supabase/tests/database/room_creation_history_security.test.sql`.
Hosted migration, pgTAP, real counts and deleted-history backfill remain
unverified until installed/tested by the project owner. Local browser tests
use provider/database doubles.

Local verification: typecheck, lint, production build, **355 unit tests** (26
files) and **92 desktop/mobile Chromium E2E tests** pass. Tests cover validated
counts, reload persistence, missing-SQL/retry behavior, an unobstructed 320px
layout and navigation from the room logo directly to the lobby. The standalone
arrow is asserted absent. The mobile count screenshot was reviewed.
