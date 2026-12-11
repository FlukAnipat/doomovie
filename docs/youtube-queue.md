# One-click YouTube room queue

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
