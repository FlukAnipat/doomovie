# One-click YouTube room queue

## Stable recovery without iframe teardown

The state channel now subscribes only to migration 003's private `sync_state`
and migration 007's `sync_queue` broadcasts. The duplicate Postgres CDC
subscription was removed: server-side publication/filter configuration must not
reject an otherwise valid private broadcast subscription. Membership and server
RLS are still checked; no public channel or client state publishing is added.
Existing heartbeat/presence reads recover room metadata changes.

Chat and Presence can now reconnect without resubscribing the playback channel
or pausing a healthy player. Drafts remain editable; sending waits for both
subscriptions and acknowledgement of Presence. A membership denial still
disconnects both channels.

After a player has loaded, room-wide connecting/reconnecting/offline states
pause that **same** media instance and disable shared commands; they no longer
unload/recreate it or reset displayed duration to zero. Reconnection uses fresh
canonical state and resets seek cooldown so changes made by another controller
are applied immediately. An ended source stays ended until its normal queue
transaction advances it. Initial loads, explicit local disconnect/chat-only,
source replacement/clearing, expired membership and unmount still tear down
media normally; this is not a reconnect grace period for revoked access.

After a real ENDED, the host waits for the approved next revision. A visible
YouTube player can start the next video directly. Consecutive requests for the
same ID are cued afresh on the same iframe. A hidden solo host holds a waiting
song until the player returns or someone joins. The last item still clears.
Local media recovery never advances the queue; a newly approved source
supersedes a failed one whether the queue or room read arrives first.
See [player continuity](player-continuity.md) for the browser and provider limits.

## Shared tap control

The player card provides **แตะเพื่อหยุด / แตะเพื่อเล่นต่อ** outside the iframe.
It uses the exact same revision-checked command handler as the bottom dock.
Default host-only permissions remain; members cannot publish playback changes
unless the room's existing shared-control policy grants that authority.
Native YouTube controls are visible (`controls: 1`). The supported `disablekb: 1`
disables iframe keyboard shortcuts; the app buttons remain keyboard-accessible.
Authorized native play/pause gestures go through the same checked room commands.
Viewers reconcile locally. App-issued transitions, local retries and ENDED
are excluded from native command publishing. No overlay, pointer-event
shield, hidden player or DOM modification inside YouTube is used.

## Tab visibility: no app-issued pause

At the user's request, changing to a hidden tab no longer sends `pauseVideo()`
from the room's document visibility handler. Hidden-document intersection
notifications are also ignored rather than interpreted as a scroll-offscreen
pause. The app does not spoof visibility or extract/proxy media. For automatic
and manual compact video windows, see [player continuity](player-continuity.md).
Whether an already playing official iframe continues is left to the browser,
YouTube and the operating system; uninterrupted background/lock-screen playback
is not guaranteed. This supersedes older statements below about an automatic
pause whenever the document becomes hidden.

New play/autoplay and local gesture recovery still require a genuinely visible
player. Explicit canonical pause, chat-only/disconnect, leaving the room and
actual scrolling offscreen in a visible document retain their normal behavior.
Returning to the tab recalibrates the clock and synchronizes current room state.

## Quiet player card

The metadata card now has a short YouTube label, track title and one status line.
Repeated author/play-state explanations were removed from the visual summary
(attribution remains in the queue). Muted/blocked local playback has a clear
**แตะเพื่อเล่นเสียง** / gesture button beside or below, never on top of the
iframe. Clicking it affects local audio only. Fullscreen/chat-only actions remain;
provider/privacy/control explanations are in a closed disclosure. Official
YouTube overlays, branding and clickable areas remain untouched; no decorative
layer masks them.

Current verification: typecheck, lint, production build, 343 unit tests and 80
Chromium E2E tests pass. Tests include a hidden-document notification without an
app pause, explicit pause authority, visible offscreen behavior and a local audio
button that does not overlap the iframe. Provider/browser behavior is simulated;
live uninterrupted background playback and physical-device behavior are not
claimed. No new SQL is required for these UI/visibility changes.

## End-of-song and reconnect stability fixes

- For a playing YouTube source, reaching the **projected** duration no longer
  issues pause/seek-to-end. Those operations can suppress YouTube's actual ended
  event. The official player finishes naturally; the host then advances/clears
  through the existing authorized revision-checked RPC. No wall-clock completion
  or member-wide automatic completion is added.
- An observed ended revision remains terminal for synchronization, so a lagging
  room clock cannot restart it before the queue transaction completes. Failed
  completion requests retry at most three times using the same expected revision.
  If older SQL returns a paused finished source, an explicit SQL 008 setup error
  is shown instead of silently claiming the room is empty.
- The official iframe uses `controls: 1`; shared/local controls remain in the app
  dock. Video, provider branding, links and provider-managed overlays remain
  visible and unobstructed. This is not a title-only or audio-only player.
- Visibility checks remeasure actual viewport/scroll-container clipping when
  playing, avoiding stale observer entries after a React reveal. Hidden tabs and
  genuinely offscreen players still cannot start.
- Presence readiness updates serialize/coalesce and retry transient failures
  before reconnecting. An HTTP snapshot read failure on otherwise subscribed
  private channels reports a read error and retries without destroying those
  channels or the player. Real socket/membership failures retain normal recovery.

Verification uses local provider/database doubles: 329 unit tests and 78
desktop/mobile Chromium E2E tests, including natural completion after the room
clock reaches duration, a failed completion RPC, repeated pause/start, reload,
local disconnect/reconnect and a transient snapshot read. Typecheck, lint and
production build pass. Hosted Supabase failures and actual YouTube playback have
not been inspected; installing SQL 008 and deploying the updated app remain
manual steps. Automatic advancement still requires the active host player.

## Compact room header

The logo, room identity, connection/presence status, invite and lobby link share
one 56px desktop toolbar instead of three stacked header rows. On narrow windows
status wraps to a compact second row; phone invite/back actions retain 44px touch
targets and accessible labels while showing icons. Copy feedback only occupies
space when there is a real message. The complete room code, username and role
remain available to assistive technology even when their visual text truncates.
No playback, account, queue or Realtime permissions change.

## Same-tab room entry

At the user's request, **สร้างห้อง** and **เข้าร่วมห้อง** now navigate in the
original tab on both desktop and mobile. The separate-window reservation,
popup fallback and lobby window notice have been removed. While creating a
room the lobby stays in place until the API succeeds; failures remain retryable
there. No popup/window-open attempt is made, even before asynchronous creation.
Direct room/invite routes, account authorization and playback rules are unchanged.

Same-tab verification: typecheck, lint, production build, 340 unit tests and 78
Chromium E2E tests pass. Entry tests make `window.open` throw and verify desktop/
mobile join, asynchronous creation and failed-creation retry stay in one tab.

## Immediate visible-player autoplay recovery

The official widget can return to `UNSTARTED` after denying sound autoplay,
without sending a second `CUED` event. After a confirmed cue, that state remains
controllable instead of stranding the sync engine in a not-ready loop.
On an initial in-room start before audible playback, the one permitted muted
fallback calls `playVideo()` immediately; it does not
wait for the next sync timer or another cue event. Autoplay-blocked and visibility
transitions also notify synchronization immediately, but ended events are left
to queue advancement rather than replayed by an immediate resync.
Canonical room state is never changed
by these local attempts, and a paused room is not started by visibility alone.
If muted playback is denied too, the existing local gesture prompt remains.
Offscreen/background restrictions and local mute/volume choices remain intact.
Local tests simulate the unstarted-after-denial behavior; live browser/provider
autoplay permission is not guaranteed.

Verification: typecheck, lint, production build, 314 unit tests and 62 desktop/
mobile Chromium E2E tests pass. Regression coverage includes an immediate muted
retry without a second cue, repeated denial requiring a real gesture, visibility
notification without starting paused rooms, FIFO completion and room clearing.
No additional SQL migration is needed for this playback-only fix.

## Empty room after the last song (008)

When the active host receives the real YouTube ended event and no waiting item
remains, the authoritative transaction clears `source` to `null`, pauses at
position zero and removes current attribution/completion metadata. Every peer
returns to the empty-player UI; the finished video is not left available for
replay. The room, members and chat remain intact. A new admission starts playing
immediately. Waiting items still advance FIFO as before.

**Existing project with 007 installed:** review/run only
`supabase/migrations/20261213000800_clear_finished_room_queue.sql` once.
If 007 is missing, install it after 006 before installing 008. Do not rerun older
migrations or `supabase/setup.sql`. No hosted SQL is applied by the coding agent.
Room-row locking, host-only automatic completion and playback revision checks
remain enforced, so a late/repeated end event cannot clear a newly admitted song.
The rollback-only queue database fixture now contains 26 assertions; live SQL/
pgTAP execution is not claimed. This supersedes the old paused-at-end behavior
described in the historical 006 section below.

## Attribution, ownership and push update (007)

The user's latest request adds member queue admission, per-item attribution,
cross removal (including the current song), owner-wide queue/playback authority,
faster Realtime updates and balanced desktop panels.

**Existing project:** if 006 is installed, review/run only
`supabase/migrations/20261213000700_queue_attribution_and_realtime.sql` once.
Do not rerun 006 or `supabase/setup.sql`. The coding agent does not apply hosted
SQL. Older queue items have unknown attribution and are labeled honestly.

- Registered active members can search and enqueue YouTube videos. This does not
  grant shared play/pause/seek/skip permissions. Default members may remove only
  their own waiting entries; the owner can remove any waiting entry and dismiss
  the current track. Existing explicitly shared-control rooms keep their policy.
- The server derives `addedBy` from `auth.uid()` and the display name from the
  account username (or room nickname for legacy fixtures). Clients cannot supply
  an author ID/name. Metadata stays with the item when it becomes current.
- Dismissing the current item either starts the next queued item or clears the
  source and pauses. A room-row lock and expected playback revision prevent
  a stale cross click from removing a newer song.
- Queue mutations emit **server-only private `sync_queue` invalidations** on the
  existing state channel. No new public/writeable channel is added. A validated
  event triggers an authorized queue snapshot read, never trusts broadcast
  content as queue state. Queue revisions reject older snapshots.
  A 15-second read is only a recovery fallback; mutations update locally at once.
- Desktop screens at least 1200×900 use full-height player/queue and browser
  columns, with chat/members in a dedicated right rail and separate
  list scroll areas. The iframe stays visible while chatting; the queue fills
  its column instead of leaving an unmatched gap. Small screens retain safe
  scrolling, and new tracks bring the existing player into view.
- Playback still starts from canonical `playing` automatically. If a visible
  player's sound autoplay is blocked, the official API tries **muted playback
  once**, never loops, silently unmutes or bypasses a browser restriction.
  The user can unmute/resume through our dock. If muted playback is also denied,
  **เริ่มเล่นในเครื่องนี้** provides an actual local gesture without requiring a
  click inside YouTube. Neither action writes shared playback.
- Attribution IDs/names and queue revisions are private database data, scoped to
  room members and retained until room deletion. Deleting an account nulls its
  author ID while keeping the historical display-name snapshot.

The earlier sections describe the 006 delivery. Permission/polling details there
are superseded by this 007 amendment.

007 verification: typecheck, lint, **310 unit tests (23 files)**, production build,
and **60/60 desktop/mobile Chromium tests** pass. The peer-room test covers
private push updates faster than fallback polling, database-shaped attribution,
own/owner cross permissions, current-song dismissal, muted autoplay without
clicking the iframe, dock unmute and bounded panel geometry at 1600×900/1000.
Desktop/mobile screenshots are reviewed. Tests use local SDK/API/database doubles;
real Supabase SQL/pgTAP execution and provider playback are not claimed. The
rollback-only database fixtures are updated for 007. No hosted SQL or deployment
is performed by the coding agent.

## Responsive room layout

- The room uses up to 1840px, with fluid side gutters instead of the site's
  narrower landing-page container. Desktop player/browser panels keep separate
  columns; below 1024px they stack. Chat/members stack below 768px.
- Smaller laptops use page scrolling rather than squeezing the player, metadata
  and queue into a short fixed-height grid. Tall desktop screens retain bounded
  panels with independent queue, search-result and chat scrolling. The
  conversation rail no longer takes height away from the queue.
- Mobile dock buttons have 44px touch targets, with safe-area bottom padding and
  matching reserved content space. Text fields use 16px on narrow screens to
  avoid focus zoom. Long titles truncate or wrap without widening the page.
- This layout does not change YouTube visibility/background playback rules,
  shared playback permissions, queue storage or Realtime behavior.
- Verification uses Chromium viewport sizes from 320px to 1920px, including
  phone landscape, tablets, short laptops and tall desktops. Regression checks
  cover page/card overflow, dock clearance, 44px dock/result actions, search-card
  title/action separation, single-line navigation labels and reaching the final
  leave button on a small phone. Screenshots use local provider/database doubles,
  not live YouTube media. Physical devices and Safari are not yet verified.

The user explicitly requested removing YouTube approval checkboxes, manual URL
checking and playable-preview admission. Real room YouTube selections now go
straight into a shared queue. Local URL classification and database authorization
remain mandatory; no playback webpage is fetched, scraped or proxied.

## Manual setup

For the existing database with 005 installed, review and run **only**
`supabase/migrations/20261212000600_room_youtube_queue.sql` in Supabase SQL Editor.
Do not rerun `supabase/setup.sql` on an existing project. No hosted SQL is applied
by the coding agent. Missing 006 gives an actionable queue error rather than a
fake local queue or a silent source replacement. Search still uses the existing
server-only `YOUTUBE_API_KEY` and migration 005.

## Behavior and boundaries

- A result's **+ เข้าคิว** or a pasted YouTube link's **เข้าคิว** immediately
  admits a normalized video ID, optional title and start offset. No metadata probe,
  preview or approval checkbox is required. Unsupported/malformed/private-host
  links remain rejected by the pure classifier.
- Empty rooms start their first item immediately with canonical `playing`.
  Other admissions append without interrupting the current source. Maximum
  **50 waiting videos**. A new item after a drained queue starts immediately.
  Existing legacy sources already positioned at their end advance after admission.
- Default host-only controls remain enforced on the server. Read-only members
  can see the queue but cannot enqueue/remove/skip; shared-control rooms use
  their existing permission policy. Automatic completion is host-only.
- The actual YouTube ended state (not a wall-clock timeout) triggers automatic
  next on the host. It uses the observed playback revision. Room-row locks and
  revision CAS prevent concurrent tabs from skipping multiple items.
  The final completion pauses at the observed position instead of replaying.
  If the host disconnects/closes the page or uses chat-only mode, there is no
  background server player: automatic next waits for an active host player.
- Admission uses a request UUID stored transactionally even after an item starts.
  Immediate retries after ambiguous timeouts reuse that UUID, avoiding duplicate
  enqueue/start. There is no automatic mutation retry on errors.
- Queue storage, completion markers and request IDs live in `private`, with no
  direct grants to clients. Public RPCs validate membership/control and return
  minimal validated snapshots. Rows cascade when the room is deleted.
- Queue snapshots refresh every five seconds while connected; local mutations
  update immediately. Canonical playback continues to use existing private
  Realtime/revision synchronization. No per-second playback writes or second
  playback iframe are added.
- The main room YouTube iframe connects automatically. Users retain **หยุดเชื่อมต่อ
  YouTube** in the bottom dock and chat-only mode as local opt-outs. Browser autoplay policy, regional
  restrictions and embed errors still apply; the app cannot approve or bypass
  those. Native YouTube sound/fullscreen controls stay available.
- Only share content you have permission to use. Removing a checkbox does not
  grant copyright or provider access rights. Netflix/uploads/HLS stay unavailable.
  The separate HTML5 admission form and demo's illustrative flows are unchanged.

## Verification

Unit tests validate normalized selection, dangerous URLs, minimal bounded snapshots,
CAS results and redacted setup/permission errors. Desktop/mobile browser tests use
original local YouTube doubles and mocked database RPCs. They do not prove live
Google credentials or live SQL execution. The rollback-only pgTAP fixture
`supabase/tests/database/room_queue_security.test.sql` covers private storage,
membership, host-only writes, FIFO, idempotent admission, stale completions and
drained queue restart; run it only on a database with 006 installed.

This increment passes typecheck, lint, **307 unit tests (22 files)**, the
production build and **54/54 desktop/mobile Chromium E2E tests**. Tests cover
immediate queue admission, automatic connection, FIFO completion/stop/restart,
missing SQL, viewer controls, same-player navigation and existing HTML5 sync.
Desktop/mobile screenshots were reviewed. Changed files pass Prettier and
`git diff --check`; the earlier repository-wide formatting exceptions remain
unchanged. Live SQL/pgTAP and real provider playback are not verified by these
checks; no hosted SQL or deployment is performed.

## Compact dashboard update

The user's follow-up screenshots are the visual reference for a compact official
iframe with track details alongside it, a current-track queue row plus waiting
list underneath, YouTube browsing on the right, and a green bottom transport dock.
The room scroll area reserves the dock's viewport space so it never covers native
YouTube controls. On phones the player/details stack; the dock stays reachable.
There is still one player across source-page navigation.

The dock's seek/play/pause/next actions use existing room authorization. Mute,
volume and player fullscreen are local only; volume/mute use the official IFrame
API, with native controls still available. No pretend HD selector, reactions,
favorites or listening-history counters are added. Offscreen/background playback
restrictions remain unchanged: **กลับไปที่ตัวเล่น YouTube** returns to the visible
player without changing room playback. This visual update needs no additional SQL.

The follow-up compact dashboard/typeahead increment passes **308 unit tests**
and **58/58 desktop/mobile Chromium tests**, including dock/fullscreen geometry,
same-player navigation, local-only mute/volume/fullscreen, debounced typing,
IME composition, stale-response cancellation and existing playback/queue cases.
The desktop/mobile viewport screenshots were reviewed. No new hosted SQL, secrets
or provider playback pages were accessed.
