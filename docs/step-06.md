# Step 6 — Provider-agnostic synchronization core

## Scope and integration boundary

This step adds the **pure, tested core**, not a working player. The live room UI,
Realtime lifecycle, SQL, generated types, dependencies and environment are
unchanged. No hosted RPC or media network request was executed by the agent.
HTML5/YouTube/external adapters remain separate Step 7a/7b/7c approvals.

Files:

- `src/lib/player/types.ts`: adapter capabilities, media snapshot, cancellation
  token contract.
- `src/lib/player/state.ts`: strict canonical state/result validation and target
  position projection.
- `src/lib/player/server-clock.ts`: monotonic server clock and bounded sampling.
- `src/lib/player/sync-plan.ts`: pure drift-correction policy.
- `src/lib/player/sync-engine.ts`: serialized revision/cancellation lifecycle.
- `src/lib/room/playback-rpc.ts`: checked command and server-clock RPC boundary.
- `tests/unit/player-{clock,sync}.test.ts`, `playback-rpc.test.ts`.

## State and units

Matches the existing database:

`{ source, status: 'playing' | 'paused', position, anchorAt, rev, by }`

`position` is seconds, `anchorAt` is server epoch milliseconds, and `rev` is a
nonnegative safe integer. Empty/external sources cannot have playing status.
Source validation here is structural; URL allowlisting/normalization belongs
to Step 9 and existing database checks still apply.

The engine only accepts strictly newer canonical revisions. It does not trust
client Broadcast, Presence, local media events, or an optimistic UI as authority.
It is scoped to one room and one adapter; recreate it when either changes.
State copies are detached so callers cannot mutate internal canonical state.

## Time model

- Samples map monotonic `performance.now()` to server epoch through the midpoint
  of a `server_time` RPC round trip; local `Date.now()` changes do not affect it.
- Require three valid samples; choose the three lowest RTT samples from the most
  recent 15 and use the median offset.
- Reject nonfinite, backwards, future, negative or >2-second RTT samples.
- Expire samples after 120 seconds; reject >1-second offset disagreement.
- Return an uncertainty estimate, not a guarantee about network asymmetry.
- The sampler makes five sequential attempts, with a 2.5-second per-request
  abort signal, and respects the owner's cancellation. Fetch implementations must
  honor the signal (the Supabase boundary uses `abortSignal`).
- Step 7 owns scheduling: calibrate on join/reconnect, refresh about once/minute,
  reset after suspension if monotonic timing is unreliable. No sampling runs in
  the Step 6 UI.

## Drift policy

Project a playing target as `position + max(0, serverNow - anchorAt) / 1000`.
Clamp to a known finite duration. Paused targets do not require a clock.

- Playing deadband: 0.25 seconds.
- With rate capability, moderate drift uses 0.97× or 1.03×; restore 1× in
  deadband or before/after large correction.
- Hard seek above 1.5 seconds with rate capability; above 0.5 seconds without it.
- Paused alignment threshold: 0.1 seconds.
- Seek cooldown: 1.5 seconds, using monotonic time.
- Pause before aligning paused state. Do not repeatedly play at media end.
- Do not extrapolate playing state with missing/stale/high-uncertainty clock.
- Never call operations unsupported by capabilities. Report limited sync instead.

These are explicit starting policies, not claims about measured real-device
precision. Tune only after HTML5/YouTube integration tests.

## Async lifecycle and browser restrictions

Actions are serialized; newer revisions coalesce while old work settles.
New state/connectivity/readiness mode changes invalidate the action token and
abort its signal. Adapters **must** cancel queued work, settle promptly on abort,
and check `isCurrent()` immediately before touching the player. An uncooperative
adapter can still block the queue; engine cancellation alone cannot undo media
side effects.

Unload on offline, chat-only, cleared or unsupported/external source. Partial
loads also unload when superseded. A source title change does not reload media;
provider/ref changes do. The owner must dispose adapter DOM, script/listeners
and media on unmount; `engine.stop()` cancels work and suppresses later updates,
not asynchronous adapter disposal.

Autoplay `NotAllowedError` becomes a Thai “awaiting gesture” state, not automatic
repeated play attempts on each tick/revision. Step 7 must unlock inside an actual
user gesture, then call `retryAfterGesture`; this method itself does not create
a browser gesture.

## Explicit commands and conflict handling

`commitPlayback` validates room ID, expected revision, position and status, then
calls only the existing `update_playback` RPC. Server membership/host-only
authorization remains definitive. No direct table updates or state Broadcast
sends are introduced.

`applied:false` returns the canonical winner without retrying or rebasing the
old user intent. Feed validated RPC/database snapshots into `engine.accept`.
An aborted or failed request may already have committed on the server: reread
canonical state on recovery rather than automatically resending.

Step 7 UI wiring must gate controls using current room settings/membership and
adapter capabilities, publish only explicit user intent (never remote-seek/
timeupdate feedback), and bound command frequency. This core does not add UI
buttons or globally queue/throttle user commands that do not exist yet.

## Verification and remaining acceptance

Unit fixtures exercise schema validation, units, duration/future-anchor handling,
clock sample filtering/expiry/cancellation, drift thresholds, capability limits,
CAS conflicts, permission/error redaction, duplicates/stale revisions, async
supersession, source changes, autoplay rejection, offline/chat-only and teardown.

No physical codecs, Storage signed URL, autoplay browser integration, YouTube
policy/API behavior or cross-device drift has been tested here. No new SQL setup
is needed. Existing browser tests remain regression checks for the room/demo;
they are not playback sync integration tests.

Final executed results:

- `pnpm typecheck`: passed.
- `pnpm lint`: passed, zero warnings.
- `pnpm test`: 116 tests in 13 files passed.
- `pnpm build`: passed.
- `pnpm exec playwright test`: all 30 regression tests passed on desktop/mobile
  Chromium, using the existing mock-backed flows.

## References

- Installed Next.js TypeScript guide (no upgrade or Next API change needed).
- https://supabase.com/docs/reference/javascript/rpc
- Existing canonical migrations and generated RPC contracts.
- Step 5's Realtime documentation: only validated canonical DB reads feed this
  engine; chat/Presence never become authoritative commands.

Stop after Step 6 review. Step 7a needs a separate “ต่อ”.
