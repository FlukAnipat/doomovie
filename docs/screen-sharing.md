# Chrome tab / screen sharing

Apply `20261214001900_room_screen_share.sql` after 018, then
`20261214002000_screen_session_hardening.sql`. If 019 has already been applied,
apply only 020; do not rerun the table-creation migration. The agent has not applied
hosted migrations. The implementation needs validation on two real devices before
claiming production readiness.

- Desktop Chrome, secure HTTPS (or local loopback) and explicit `getDisplayMedia`
  picker approval are required. Select a browser tab and enable tab audio.
  Window/desktop audio varies by OS/browser. Mobile may receive but not capture.
- The room owner publishes; up to four other room members explicitly request
  reception. Signaling RPCs derive sender identity from Auth, enforce private
  membership, host-only offers, destination membership, session expiry and bounded
  payloads/rates. No public Realtime broadcast channel is used.
- WebRTC sends media directly, unrecorded. Signaling SDP/ICE is private; entries
  older than five minutes are pruned on subsequent signaling/start activity, and
  the room's entries are deleted on a successful stop. No scheduled cleanup is
  installed, so abandoned entries can remain until later activity/deletion. It can
  contain network connection metadata, never print it to logs. Google STUN is used
  for network discovery. There is currently **no TURN relay or SFU**; restrictive
  NAT/firewalls may not connect. Do not promise universal connectivity.
- The UI is simply **แชร์จอ**, without a quality selector. Capture requests native
  source dimensions (no forced 720p/1080p downscale), up to 60 fps, with a
  30 Mbps **per viewer** encoder ceiling and `scaleResolutionDownBy=1`. Capture
  detail hints prioritize clear imagery. Four viewers can require up to 120 Mbps
  upload; the browser still adapts to bandwidth, source and CPU constraints.
  These are quality targets, not guaranteed delivered resolution/fps or zero jitter.
- Member source menus show only their normal labels. Locked items are dimmed
  disabled buttons without lock/coming-soon badges. Effective access refreshes
  every five seconds while the page is visible and on focus; a failed refresh
  disables source tools instead of reopening a locked item. Source tools also
  remain disabled during the initial access lookup. Direct URLs render only an
  unavailable notice, not the underlying search/link form. The persistent player
  and chat are not unloaded by a lock.
- Host source audio is paused transactionally when screen sharing begins; it is
  not automatically resumed when sharing stops. Local preview is muted.
- Stop, browser stop-capture, room component teardown or connection loss stops
  all capture tracks and closes peers. Session heartbeat expires after 30 seconds.
  Updated clients send a live-capture flag so merely polling after a local failure
  cannot indefinitely renew a stale broadcaster session.
  Screenshare is separate from the canonical URL/YouTube source, so room queue and
  chat are not replaced.
- Admin has a separate **แชร์จอ** source policy; member locks are enforced on
  capture start and signaling. Admin exceptions do not bypass room membership or
  host ownership.
- The room source navigation now includes **แชร์จอ**, alongside YouTube and
  links, at `/room/[code]/screen`. Capture survives tab navigation; returning to
  the menu retains the same video/peers. Every status read supplies the authorized
  roster; the host closes peers for departed or newly locked members. A failed
  status check stops capture instead of leaving it running without authorization.
- The shared video is mounted into the main player stage, not a second sidebar
  player. The original source instance remains underneath, paused. Normal playback
  controls are disabled while the screen session is active; a database trigger
  also rejects attempts to play an ordinary source over screen-share audio.
  Empty rooms can start sharing without a pre-existing URL/YouTube source.
- On an active share, other members see a main-stage invitation even while on
  another source menu. **รับชมบนจอหลัก** is an explicit receive action; audio
  permissions still depend on the browser. The main-stage toolbar exposes audio,
  fullscreen and stop/leave actions without requiring a return to the screen tab.
  Local sender preview remains muted to avoid feedback.
- No third-party playback page is fetched, parsed or extracted. Screen capture
  does not bypass DRM, subscription rights or capture protection. Protected video
  can appear black; no bypass is offered.

Remaining acceptance: Chrome tab+audio on real desktop, two-device delivery,
four-viewer bandwidth, denied/canceled picker, tab closing, room deletion, NAT
failure and mobile receiving. SQL pgTAP tests are provided but require a running
disposable Supabase. TURN with short-lived server-issued credentials would be a
separate deployment/infrastructure increment.

Local browser verification uses two isolated authenticated browser contexts,
real RTCPeerConnections on loopback, generated canvas video, mocked RPC signaling,
and no external STUN server. Desktop/mobile-layout tests received decodable video
and verified capture tracks ended on stop. This is not real-device/internet/audio
verification.
