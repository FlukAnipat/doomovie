# Step 7a — HTML5 player and real-room integration

## Scope

- `<video playsInline>` adapter with bounded metadata/canplay waits, codec checks,
  guarded play/pause/seek/rate operations and cancellation-aware cleanup.
- Live-room HTML5 selection with rights confirmation and optional title.
  Accept only direct HTTPS `.mp4`/`.webm` references; never fetch/proxy media on
  the application server. Provider URL parsing beyond this minimal boundary
  remains Step 9.
- Custom playback controls: authorized play/pause and direct timeline scrubbing.
  No native controls, media-event-to-RPC feedback, automatic command retry or
  client-authored state Broadcast. A 500ms command gate bounds user commands.
- Checked `set_room_source`/`update_playback` RPCs use canonical revisions. CAS
  conflicts adopt the winner and require a fresh user action. Command requests
  have a 10-second abort signal; uncertain failures reread state instead of
  replaying the command.
- Every viewer can mute/unmute or explicitly unlock local playback without
  changing shared state. Browser autoplay rejection has a visible Thai action.
- Clock calibration on connect/reconnect/visibility and once/minute, with sync
  ticks once/second. Reconnect discards old clock samples.
- Private Storage playback accepts canonical same-room object paths only and
  requests 600-second signed URLs through the authenticated SDK. URLs live only
  in adapter memory and refresh at eight minutes through a reload from the
  current canonical playback anchor. Existing signed URLs are not immediately
  revoked by membership changes; the room lifecycle unloads honest clients.
- Readiness/codec/network failures and chat-only mode keep chat available.
  Presence tracks readiness changes, while the next 30-second heartbeat persists
  `can_play`. Advisory Presence is not permission or proof of delivery.
- Source signatures are not accepted in the direct-link form. No Storage upload
  UI, YouTube adapter, Netflix integration or source-policy expansion is added.

## Files

- `src/lib/player/html5-adapter.ts`, `html5-source.ts`, `sync-engine.ts`.
- `src/hooks/use-html5-player.ts`, `use-room-realtime.ts`.
- `src/components/room/live-player.tsx`, `live-room.tsx`, `live-room.module.css`.
- `src/lib/room/playback-rpc.ts`, Realtime controller/transport readiness.
- Unit adapter/source/lifecycle tests and native-media browser integration fixture.

No dependency, SQL migration, generated type, Next configuration or environment
change is required.

## Adapter lifecycle

The adapter waits for playable readiness before resolving load, and unregisters
listeners/timers on success, error, cancellation and disposal. A 15-second wait
prevents metadata queues hanging forever. Native `play()` rejection reaches the
engine so autoplay remains a user-gesture problem, not a retry loop.
Source resolution also has a 10-second deadline. Storage signing may finish
after cancellation at the SDK/network layer; its late result is ignored and
cannot set a new media URL.

Old action tokens cannot perform new operations. Cancellation pauses an ongoing
play attempt; a late completion is paused only if it still belongs to the same
adapter generation, never a newly loaded source. Disposing aborts pending work,
clears the source and stops local playback.

Engine reload renews signed URLs without persisting them or changing revisions.
The media source is reloaded and aligned to the latest canonical target, rather
than trusting the previous local currentTime. UI playback state follows the
engine's monotonic revision so delayed older database reads cannot rewind the
displayed controls.

## Browser, accessibility and hosting limits

- MP4/WebM extension and MIME are not a guarantee about the contained codecs.
  Browser metadata/error events are the final compatibility signal.
- Remote servers must allow ordinary browser playback and support byte-range
  requests for reliable seeking; redirects/auth/cookie restrictions can fail.
  No workaround bypasses DRM or provider restrictions.
- The direct-media origin receives the viewer's network request/IP. The source
  dialog warns about this; use authorized hosts and HTTPS only.
- Unknown/infinite duration can play, but the finite seek slider is disabled.
- Custom controls have visible labels, keyboard-operable buttons/range input,
  and status/error announcements. This step does not generate captions for
  user-provided videos. Caption-file input is not yet implemented.
- Leaving, going offline or choosing chat-only unloads local media. Rejoining/
  reconnecting reloads and resynchronizes from canonical state.
- No native PiP/remote playback controls are offered. Browser/OS extensions can
  still manipulate local media; they do not gain database control rights.
- SSR renders UI only; media and Auth run on the client. A lack of a playable
  source never creates fake readiness.

## Verification

Unit tests use a narrow media double for readiness, aborts, stale async work,
autoplay, timeout, codec rejection, signed-path validation, renewal timer cleanup
and actual-readiness propagation to Presence/heartbeat.

Playwright creates original silent WebM footage with Canvas/MediaRecorder at
test time. The actual browser `<video>` decodes and plays it; only Supabase,
Realtime and the media HTTP response are mocked. The HTTP fixture implements
`206 Partial Content`/`Content-Range` so native seeking is exercised, not replaced
by fake media properties.

Two independent browser contexts cover rights confirmation, source selection,
host-only controls, local user-gesture unlock, native play/pause/seek following,
absence of viewer playback writes, chat-only/reentry and offline media unload/
reconnect. Existing room/demo
tests are regression coverage. This does **not** prove real hosted Storage
signatures, live RLS/WebSocket timing, arbitrary MP4 codecs or cross-device drift.

During development, an unnecessary WebM fixture metadata rewrite corrupted the
recording container; it was removed after checking the native recording already
contained valid metadata. Seeking then exposed the need for a proper Range
response in the media fixture. The final test uses unmodified original footage
and native media behavior, not mocked media state.
The Presence fixture also advances `phx_ref` on track changes, matching server
reconciliation semantics. Paused native seek assertions use the engine's
100ms deadband (plus 10ms rounding tolerance), not an unsupported 50ms promise.

Final executed local results:

- `pnpm typecheck`: passed.
- `pnpm lint`: passed, zero warnings.
- `pnpm test`: all 127 tests in 14 files passed.
- `pnpm build`: passed.
- `pnpm exec playwright test`: all 32 tests passed on desktop/mobile Chromium.

## Manual hosted acceptance — user-run

1. In a room you own, choose **เพิ่มวิดีโอ**. Paste an authorized direct HTTPS
   MP4/WebM link, confirm rights, and save. No new SQL is needed.
2. Invite a second browser/profile. Allow playback locally if prompted. Check
   host play/pause and explicit seek reach the viewer; viewer controls stay
   disabled with host-only control enabled.
3. Verify mute/unlock never changes the other viewer's state.
4. Try an inaccessible or unsupported file: Thai error, retry and chat remain.
5. Toggle chat-only while playing. Confirm local media stops; returning aligns
   with the latest room state. Repeat offline/online and tab suspension.
6. Confirm no feedback RPCs come from remote seeks/timeupdate, and test a source
   change while the previous source is still loading.
7. If the room already has an authorized private Storage object reference,
   verify playback and renewal after eight minutes. Actual upload UI is not
   provided in this step. Do not paste signed URLs into chat or source forms.
8. Check on iOS/Android/Safari as well as Chromium before production. The agent's
   automated native-media checks cover Chromium only.

## Documentation reviewed

- Installed Next.js Server/Client Components guide.
- https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/play
- https://supabase.com/docs/reference/javascript/storage-from-createsignedurl
- Existing Supabase RPC/Realtime documentation and schema contracts from Steps 3–6.

Stop for Step 7a review. Step 7b (YouTube) needs separate approval and its own
official policy/API review.

## Simplified movie-style controls

Following user feedback, replaced the separate control card and “ไปยังเวลา”
form with a compact gradient-backed bar inside the video: play/pause/replay,
mute, elapsed/duration, timeline and fullscreen. The progress thumb follows the
actual playback position except while the user is scrubbing. Hour-long movies
use `h:mm:ss`. The browser-permission button appears only in the autoplay-blocked
overlay, not as a permanent competing action.

Pointer scrubbing submits one explicit command on release, not on every input
event. Keyboard changes are coalesced for 400ms after key release. Cancel/unmount/
source replacement clears pending scrub work. The hook checks the source ref
again before accepting a scrub/toggle intent, so an old interaction cannot seek
a newly replaced source. Existing CAS/permission checks and command bounds stay
in force.

Standard fullscreen includes the video **and** its custom controls and respects
mobile safe-area padding. Older iOS versions can fall back to the video element's
native fullscreen player; native controls affect local playback only and do not
grant shared room permissions. Unsupported/denied fullscreen shows a Thai message.
Entering/exiting fullscreen, mute and gesture unlock never publish playback RPCs.
Fullscreen state follows both standard and WebKit events, including Escape/
native exit. Actual Safari/iOS/Firefox device testing remains manual.

Browser coverage includes pointer and keyboard scrubbing without a submit button,
one RPC per drag, fullscreen entry/exit and controls visible within the stage at
320, 360, 667 landscape, 768 and 1440px. Unit tests cover standard/native
fullscreen fallbacks and movie timestamp formatting.

Final refinement verification: typecheck, zero-warning lint, build and formatting
passed; all 131 unit tests and 32 browser tests passed. Reviewed desktop, mobile
and autoplay-blocked screenshots. The browser test waits for the debounced seek
RPC itself before checking its result, avoiding a false pass when the previous
paused position already matched the new target. No schema/dependency changes.
