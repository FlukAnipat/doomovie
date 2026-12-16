# Search, private collections and screen setup

## Repair old whitelist failure (031)

032 adds `policyCompatible` readiness reporting so the Admin panel can explain
this failure before offering Restore. Apply 031 to repair the whitelist first,
then 032 for diagnostics. Neither migration automatically unlocks screen sharing.

`restore_screen_policy` can fail with PostgreSQL `23514` on
`source_access_key_check`, with failing row `(screen, t, 0)`, when 019's
constraint change is absent despite installed screen functions.

For this confirmed case, review and run only
`supabase/migrations/20261215003100_repair_screen_source_constraint.sql`
after 030. It atomically replaces the five-key whitelist with the six known
source keys and updates Admin availability reporting, preserving every existing
lock and revision. It does not drop/recreate tables, grant user roles, open
services, or manufacture signaling objects. The repair is safe to rerun.

After execution, reload Admin screen settings, use Prepare screen settings if
the row is still missing, then explicitly unlock. A `55000` installation error
still means signaling/status objects must be checked separately. Do not rerun
016/019 or `setup.sql` blindly. The app displays a sanitized distinct message
for an old whitelist instead of claiming every failure is generic connectivity.

## Expanded official search

Search and popular charts request up to 50 results per official API page.
Search keeps Google's relevance ordering and exact user query; it does not impose
Thai region/language parameters, add genre words, or scrape web search/playback.
Thai popular music charts intentionally retain their Thai music scope.
Validated opaque `nextPageToken` values allow explicit Load more requests. Every
page rechecks authentication, room membership, locks and the existing search budget
before cached provider access. Keys remain server-only headers.

The UI preserves cards on pagination errors, removes overlapping video IDs and
cancels old queries. Up to 500 unique cards are retained per query for bounded
rendering. Beyond this the UI recommends refining the query. More pages consume
the existing API budget; actual availability/ranking still belongs to YouTube,
and only embeddable videos are searched. This is not identical to personalized
youtube.com search.

## Private favorite collections (029)

Apply 029 after 028. Users create up to 20 named collections and retain the
existing 200-video bookmark limit. One bookmark can belong to several collections.
The small dropdown next to each heart uses checkbox menu items; creation is a
separate named modal, followed by explicitly checking where the video belongs.

Selecting a collection also saves the heart using the ordinary validated
bookmark boundary. Unchecking removes only that collection membership. Removing
the heart deletes all its memberships, not the collections. Names are trimmed,
case-insensitively unique per user and limited to 40 characters. Foreign-owner
collection IDs fail. Authenticated users cannot read underlying tables directly.
The favorites tab filters All, Unfiled or a custom collection. Collections do not
modify YouTube likes, queues, recommendations or rewards.

## Screen readiness (030)

An Admin screen panel with no policy item previously displayed “ยังไม่ทราบสถานะ”
and a disabled toggle without explaining why. The updated UI identifies missing
settings, and 030 adds protected checks for the screen policy, signaling tables/
functions and the hardened status signature. It does not claim that browser
permissions, four-viewer delivery, TURN connectivity or capture-protected content
have been tested.

Apply 030 after 029. The admin-only Restore policy action is available only when
signaling/status are already installed. It inserts a **locked** missing row,
never overrides an existing lock; the Admin must then explicitly unlock. It is
not a substitute for installing the screen backend.

For an existing hosted project with uncertain migration history, first run the
read-only `supabase/diagnose-screen.sql`. If backend objects are missing, inspect
019/020 installation state and apply only the missing migrations/repair needed;
do not blindly rerun table-creation scripts or the entire setup bundle. The
agent does not apply hosted SQL. Browser RPC errors for missing installation now
say the service installation is incomplete, not merely a network error.

After installation/unlock, use a desktop Chrome/Edge HTTPS tab, start from the
owner's room and allow browser capture. Audio availability depends on capture
source/browser. Direct WebRTC still has no configured TURN relay; restrictive
networks can fail. No capture or provider-access restriction is bypassed.
