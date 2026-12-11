# Step 7b — official YouTube playback

## Scope

Added the official YouTube IFrame API adapter and switched the live hook to
`use-room-player.ts`. `RoomAdapter` selects one active HTML5/YouTube adapter;
the existing canonical revision, server clock, capability-based sync, CAS RPCs,
host-only authorization and readiness remain authoritative. No SQL, dependency,
environment, CSP, Netflix or HLS changes.

The source contract remains `{ provider, ref, title? }`; YouTube `ref` is only
the validated eleven-character video ID. Classifier timestamps are applied
as a second checked, paused playback revision after source admission. If another
controller changes the room between those RPCs, the timestamp is not forced
over their change. Source admission and timestamp are not atomic.

## Official documentation reviewed

- https://developers.google.com/youtube/iframe_api_reference
- https://developers.google.com/youtube/terms/developer-policies
- https://developers.google.com/youtube/terms/required-minimum-functionality

The official script is lazy and shared, with a 15-second deadline and retry on
script failure. The iframe retains native controls, branding, links and ads.
`origin` is the actual browser origin; `playsinline=1`, `controls=1`,
`autoplay=0`. No deprecated branding-suppression flags, API keys, OAuth,
download endpoints, scraping, hidden URL extraction or proxy.

## Consent and UI

Recognizing a YouTube URL never contacts YouTube. Rights confirmation and
explicit acceptance of the linked doomovie/YouTube terms and privacy disclosure
are required before creating a preview. The sender must **actually play** the
preview before loading the source into the room. Edits, menu/rights/consent
changes or closing destroy that preview and invalidate admission.

Every viewer grants consent locally; it is not read from room Presence, stored
in localStorage or granted by the host. Consent lasts only in this mounted room.
Withdrawing consent, chat-only, disconnection or unmount unloads the iframe.
Opening the source modal suspends the old room media before previewing another.
The shared API script may remain loaded; no player is kept playing in the
background. Hidden documents pause YouTube; programmatic play requires more
than half the frame to be visible. The preview also pauses on page hiding.

Room-wide controls are **below**, never over, the iframe. Native YouTube controls
remain available even for guests; they affect local playback only, never publish
canonical commands. The next sync correction returns local drift to room state.
Audio/fullscreen use YouTube's own controls, with no duplicate custom overlays.
The iframe has a minimum 200×200 viewport.

Autoplay blocks never cause silent muting or an RPC. Users can press play inside
YouTube to unlock locally. The adapter has no playback-rate capability; it uses
normal play/pause/seek correction only. Official errors 2/5/100/101/150/153 have
actionable Thai guidance, including embedding disabled and missing referrer
identity. A viewer failure leaves chat and other viewers independent.

## Limitations / public-release gate

Buffering, browser policies, region/account restrictions and independently
served ads can make viewers diverge. We do not inspect, conceal or bypass ads
or restrictions; no frame-perfect or ad-aware synchronization is claimed. The
public API does not provide a reliable advertisement-identification signal.
Provider behavior and policy compliance need actual-provider acceptance before
public release; mocked tests cannot certify them.

`/privacy` and `/terms` disclose the current development behavior and link to
YouTube Terms/Google Privacy. They explicitly mark retention/deletion policy,
operator contact and legal/public-launch review as unfinished. These pages are
not a claim that legal review or all production policy obligations are complete.
No API activity is used to collect YouTube account data.

## Verification

Unit tests cover official parameters, lazy single script, existing callback,
playback visibility, error codes, blocked autoplay, cancellation before script
completion, unready-player timeout and destruction. Browser tests intercept the
official script with an original local API double and iframe HTML: consent
before any request, actual preview playing, timestamp, host controls, guest
read-only behavior, minimum frame size, controls outside the image, withdrawal
and chat-only cleanup.

No external YouTube video, hosted mutation, Safari/iOS device or cross-device
session was tested automatically. For user acceptance: choose a video you have
rights to share and that permits embedding; play its preview, load it, have a
second member consent, and test play/pause/seek, source switching, autoplay,
fullscreen and unavailable/embedding-disabled videos. No SQL setup rerun.

Final local verification:

- `pnpm typecheck`, `pnpm lint` (zero warnings), `pnpm build`: passed.
- `pnpm test`: 236 tests in 19 files passed.
- `pnpm exec playwright test`: 34 desktop/mobile Chromium tests passed, including
  observed adapter play/pause/seek in the second viewer, not just canonical labels.
- Desktop/mobile source/player screenshots reviewed; browser geometry assertions
  verify a minimum 200×200 iframe and room controls below the image.

The first browser rerun caught an old test selector assuming a single checkbox.
It now selects rights consent by accessible name; all native-media regressions
remain intact. No automatic real-provider acceptance was performed.

## Follow-up — authorized LAN-room diagnosis

The user subsequently authorized testing their running LAN room. Joined as an
ordinary test member, accepted YouTube locally, and observed the official
IFrame API. The real embed loaded without an API/provider error. With the room
paused, pressing native YouTube play produced `PLAYING` then `PAUSED` within
about 32ms, because canonical host-only playback correctly remained paused.
The UI previously said “synced” without explaining this distinction.

Fixed that ambiguity with visible **เล่นทั้งห้อง / หยุดทั้งห้อง** labels,
paused-room instructions for host and guests, and controls directly beneath
the frame (before the longer disclosure). Native play is a local unlock, not
an authorization to mutate room state.

Also fixed the visibility path: `play()` previously silently returned when the
frame was not sufficiently visible, allowing the engine to report synced
without playing. It now reports `limited` with actionable guidance, without
setting the browser-autoplay gesture block. Starting room playback scrolls the
frame into view; “กลับไปที่ตัวเล่น YouTube” returns to it without any RPC.
Background playback and the greater-than-half-visible rule remain enforced.

Verified actual YouTube playback and advancing time in a 390px browser using
the selected real embed. The **playing room snapshot was simulated only in
that browser**, leaving the hosted canonical source/playback untouched.
Observed state `PLAYING` and advancing position, zero playback/source RPC
writes, and no page exceptions. Test memberships were left through the app.
This is not a claim of real hosted host-to-guest command acceptance or complete
Safari/provider/ad testing; host commands and visibility recovery remain
covered with the local API double.

Regression tests now check native guest play cannot start a paused room,
offscreen pause reports the visibility limitation, return-to-frame resumes
without a revision/write, and starting with room controls after scrolling
brings the frame back into view. Local checks: 237 unit tests in 19 files,
34 desktop/mobile E2E tests, typecheck/lint/build and formatting.

## Follow-up — flashing / asynchronous transport

Observed real API calls included `seekTo → pauseVideo → playVideo → playVideo`
while joining a playing room, followed by a seek correcting roughly 0.64s of
drift. The old synchronous API double did not model those asynchronous command
acknowledgements well enough.

Changes:

- Source attachment has a separate lifetime from playback revisions. New
  play/pause/position revisions for the same source keep its pending iframe
  load, but obsolete transport plans still cannot run. Changing/clearing the
  source, revoking consent/chat-only, disconnecting, explicit reload or stopping
  cancels attachment. This avoids destroying/recreating a loading player for
  ordinary canonical updates.
- YouTube seek receives the canonical desired status, so joining a playing
  room does not inject pause immediately before play.
- Pending native play/pause requests are deduplicated until acknowledged or a
  bounded two-second retry deadline. A regular programmatic PLAYING event is
  no longer treated as a new gesture unlock and immediate sync request.
- YouTube-only drift policy uses a 1.5s playing / 0.35s paused deadband and a
  five-second seek cooldown to avoid repeatedly buffering for subsecond jitter.
  HTML5's existing correction policy is unchanged. This is deliberately not
  frame-perfect synchronization or advertisement detection.

Regression tests cover same-source updates during a pending load, cancellation
on offline/chat-only/stop, duplicate asynchronous transport, seeking without an
intermediate pause, and provider-specific drift policy.

Final verification for this fix: typecheck/lint/build passed, all 243 unit tests
in 19 files and all 34 desktop/mobile E2E tests passed. The browser double now
uses asynchronous PLAYING acknowledgement with an intermediate buffering state.

Repeated the authorized real-embed observation for 20 seconds, using a locally
simulated playing snapshot only (no hosted source/playback writes). Observed
one created player, zero destroyed players, one cue, one seek and one play,
with no pause/play repetition or API error during that observation. Playback
advanced to about 35 seconds. This bounded check does not guarantee behavior
for every codec, ad, provider restriction or physical device. Left the test
membership through the application afterward.
