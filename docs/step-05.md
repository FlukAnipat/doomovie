# Step 5 — Private Realtime lifecycle, advisory Presence and ephemeral chat

## Scope

- Two private topics per room: `room:{channel_id}:chat` (Broadcast/Presence) and
  `room:{channel_id}:state` (receive-only authoritative state invalidations).
- Realtime authenticates through the SDK's access-token callback using
  `setAuth()` without a manual token override. Auth refresh/sign-out listeners
  are cleaned up and auth work is deferred outside the auth callback lock.
- Controller subscribes once per channel instance, tracks after subscription,
  and waits for both channels plus Presence acknowledgement before enabling chat.
- Playback can continue while the chat channel reconnects independently. After a
  chat failure or repeated Presence timeouts, verify membership and topic before
  rejoining chat. A changed topic, state disconnect or expired membership still
  affects both channels. The browser SDK uses worker heartbeats when available.
- Private broadcasts on the state channel invalidate the local snapshot.
  Re-read the canonical room and members after subscribe, Presence sync,
  room change, reconnect, and successful 30-second membership heartbeat.
- A changed `channel_id` removes both previous channels and recreates them,
  ignoring stale callbacks using generation tokens. SDK 2.120 reuses topics;
  a per-client removal barrier prevents premature topic reuse, including during
  StrictMode teardown/setup.
- Offline detection closes channels and disables sending. Retry backoff is
  1–30 seconds. Visible-tab/network recovery can rejoin after membership expiry,
  still subject to the database seat limit. Explicit retry is also available.
- Presence is validated, bounded and deduplicated across tabs by user ID. The
  roster/nicknames/owner come from the database. Presence and client Broadcast
  identities are advisory and cannot establish identity or authorize playback.
- Chat validates 1–500 characters, uses acknowledgement (not proof of recipient
  delivery), deduplicates IDs and retains at most 100 messages in this page's
  memory. No chat history, replay, persistence or offline send queue.
- UI retains drafts after send errors, shows connection status, escapes text
  through React, and scrolls only when the reader is near the bottom.
- Brief player buffering does not immediately toggle Presence readiness. One
  missed membership heartbeat prompts a fresh authorized read before resorting
  to a full reconnect. A confirmed membership denial takes effect immediately.
- No dependencies, schema changes, generated types or hosted settings changed.

## Files

- `src/lib/room/realtime-model.ts`: payload schemas and advisory Presence merge.
- `src/lib/room/realtime-controller.ts`: lifecycle and ephemeral message state.
- `src/lib/room/supabase-room-transport.ts`: typed SDK boundary.
- `src/hooks/use-room-realtime.ts`: browser/auth event lifecycle and cleanup.
- `src/components/room/live-chat.tsx`, `live-room.tsx`, `live-room.module.css`.
- Unit lifecycle/transport tests and mocked browser WebSocket protocol fixture.

## Security and operational limits

Realtime caches channel permissions until reauthorization. Channel rotation and
the canonical-data re-read prevent honest clients continuing on an old topic,
but this is not instant revocation of a malicious already-authorized socket.
Polling detects missed changes within approximately 30 seconds while active.
Keep public channels disabled and JWT lifetime short as documented in Step 3.

Chat members can impersonate another member's claimed sender ID. Resolving its
nickname from the database avoids arbitrary payload names but does not prove the
sender identity. UI explicitly states this limit. If authenticated attribution,
moderation or durable history becomes a requirement, use server-mediated chat;
never use these broadcasts for permissions, payments or playback authority.

Client send throttling (750 ms) and bounded incoming processing (20 valid
messages/second) protect the UI, not the service against malicious clients.
Production abuse controls remain Step 10/12. No raw backend errors/tokens are
logged or shown.

State Broadcast is only a validated invalidation hint. State is reread under
RLS and never applied from chat/Presence. Playback processing is Step 6.
New members' first message can be dropped while the canonical roster is being
refreshed; chat is best-effort and has no delivery/replay guarantee.

Closing a tab does not execute `leave_room`; the guest lease expires instead.
Explicit leave stops this room controller after the checked RPC succeeds.
Another tab sharing the same anonymous identity also shares its membership;
an explicit leave revokes that shared seat until another tab rejoins.

## Verification

Unit tests cover authorization, dual subscribe/cleanup, post-subscribe track,
multiple-tab Presence, malformed/foreign payload rejection, topic rotation and
stale callbacks, offline/recovery, expiry/rejoin, retry cancellation, auth work
resolving after teardown, state invalidation, send acknowledgement/dedupe/bounds,
private topic configuration and removal barriers.

Playwright uses a local Phoenix WebSocket mock matching the pinned SDK's JSON
control frames and binary JSON Broadcast frames. It verifies private joins,
escaped chat rendering, incoming messages, offline send disable/draft retention,
reconnect, reload without chat history, channel rotation, leave and layout.
It does not connect to hosted Realtime or prove live WebSocket RLS.

Final executed local checks:

- `pnpm typecheck`, `pnpm lint` (zero warnings), `pnpm build`: passed.
- `pnpm test`: 95 tests in 10 files passed.
- `pnpm exec playwright test`: all 30 desktop/mobile Chromium tests passed.
- Reviewed the 360px screenshot and layout/no-overflow assertions.

The initial browser run exposed an outdated JSON-only WebSocket fixture; it was
corrected to decode the pinned SDK's binary JSON Broadcast push format rather
than changing application behavior or weakening assertions.

## Manual hosted acceptance (not executed by the agent)

1. Open a room in two browser profiles. Wait for “เชื่อมต่อแล้ว” in both.
2. Verify roster and advisory Presence update when the second profile joins.
   Send a message each way; test Thai/emoji and literal `<img ...>` text.
3. Open a second tab with the same identity: it must not take another seat.
4. Take one browser offline. Its chat must disable and draft remain; reconnect
   and verify canonical data is reread without replaying offline messages.
5. Suspend a guest more than two minutes; activate it again and verify checked
   rejoin succeeds only if a guest seat is available.
6. Explicitly leave from one profile. Verify remaining active clients rotate
   both topics and refresh roster; no client sends on `:state`.
7. Inspect that only private channels are used and that outsider access is
   rejected. Live negative authorization requires a separate nonmember session.
8. Repeat token refresh, navigation, repeated mount/unmount and network loss.
   Never paste tokens or secrets in chat; report only redacted errors/statuses.

No SQL rerun is needed. Do not claim hosted integration passed until the user
confirms these checks. Step 6 requires separate approval.

## References reviewed

- https://supabase.com/docs/guides/realtime/authorization.md
- https://supabase.com/docs/guides/realtime/presence.md
- https://supabase.com/docs/guides/realtime/broadcast.md
- Installed `@supabase/realtime-js@2.120.0` source: `RealtimeClient.ts`,
  `RealtimeChannel.ts`, `lib/serializer.ts` for channel reuse, token behavior,
  Presence tracking and binary Broadcast format.
