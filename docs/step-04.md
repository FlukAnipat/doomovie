# Step 4 — Anonymous identity and real rooms

## Scope

- Pinned `@supabase/supabase-js@2.120.0` (requires Node >=22) for typed Auth/RPC.
- Lazy browser client, persisted anonymous session, coalesced in-flight sign-in.
- `POST /api/rooms` validates origin, bearer user via `getUser`, content type,
  JSON length and nickname. Uses a request-scoped publishable-key client
  carrying the user's bearer token; never a service-role key.
- Cryptographic eight-character room codes; retry unique violations at most five
  times, never retry permission or other database errors.
- `/room/[code]` joins using the checked RPC and reads room/members under RLS.
  No public metadata lookup before membership. Loading happens in the browser
  after authentication, so private room details are not server-cached.
- Nickname in guarded localStorage, never in the invite URL.
- Heartbeat every 30 seconds plus tab-visible recovery, explicit leave, invite
  copy fallback, full/not-found/permission error mapping and retry UI.
- Demo retained at `/demo/room/[code]`; real rooms never show invented members,
  chat or playback controls. Invalid codes do not fall back to a demo.

## Files

`src/lib/supabase/browser.ts`, `src/lib/room/*`, `src/app/api/rooms/route.ts`,
`src/app/room/[code]/page.tsx`, `src/app/demo/room/[code]/page.tsx`,
`src/components/room/live-room.tsx`, homepage/nickname dialog and tests.

## Limits and risks

- Anonymous accounts are lost when browser data is cleared. Reuse existing
  sessions rather than automatically creating another account on auth errors.
- Guest membership expires after two minutes without a successful heartbeat.
  Suspended tabs may need explicit rejoin; a seat is not guaranteed.
- Roster is a snapshot at join time, explicitly labeled. Realtime, chat and
  playback sync are not part of this step. `can_play` remains false.
- No leave RPC on component cleanup: StrictMode/reloads must not accidentally
  evict membership. Closing a tab relies on the guest lease.
- Origin validation is not rate limiting. CAPTCHA, abuse limits and deployment
  hardening remain required before public production use (Step 10/12).
- No hosted mutations or credential inspection were performed by the agent.

## Verification

Local unit tests cover code generation, validation, unavailable storage,
collision retries, safe error mapping, auth reuse/concurrency/failure recovery
and Route Handler validation/authentication using mocks.

Playwright exercises the homepage/demo and mock-backed real-route create,
reload/session reuse, heartbeat, leave and malformed code behavior on desktop
and mobile. Browser mocks do not prove hosted Auth, PostgREST or RLS integration.

Final executed results:

- `pnpm typecheck`, `pnpm lint`, `pnpm build`: passed.
- `pnpm test`: 74 tests in 8 files passed.
- `pnpm exec playwright test`: 28 tests passed on desktop/mobile Chromium.
- An initial E2E run had two selector failures because Next.js has its own alert
  announcer. Scoping the assertion to `main` resolved the ambiguity without
  changing application validation.

## Manual hosted acceptance

1. Restart dev server if needed. Create a room with a nickname.
2. Reload: code and identity remain, with no new anonymous sign-in.
3. Copy invite into a separate browser profile and join under another nickname.
4. Check missing code and sixth-person rejection (host seat reserved).
5. Leave explicitly and verify the seat can be reused. Keep a guest open for
   more than two minutes and verify heartbeat preserves membership.
6. Clearing browser storage creates a different identity; do not expect host
   ownership to transfer.

These live checks are for the user to perform; no live-pass claim is made here.
No new SQL migration or setup rerun is needed.

## Documentation reviewed

- Installed Next.js `node_modules/next/dist/docs/app/api-reference/file-conventions/route.md`
- https://supabase.com/docs/guides/auth/auth-anonymous.md
- https://supabase.com/docs/reference/javascript/initializing
- https://supabase.com/docs/reference/javascript/auth-getsession
- https://supabase.com/docs/reference/javascript/auth-getuser
- https://supabase.com/docs/reference/javascript/rpc

Step 5 (Realtime lifecycle) must wait for the user's next approval.

## LAN origin correction

The user reported `403` when creating a room through `192.168.137.1:3000`.
The origin gate now compares the browser Origin against the incoming Host with
the request protocol, rather than relying on Next.js's reconstructed URL host
(which can be the localhost bind address). It does not trust
`x-forwarded-host`, allow arbitrary origins or bypass bearer verification.
Regression tests cover matching LAN hosts and rejection of different hosts,
ports, schemes, null/missing origins and misleading suffixes.

Post-fix typecheck, lint, build and all 81 unit tests passed.
All 30 Playwright tests passed, including a request to the actual Next.js API
with a LAN Host/Origin and no bearer: it correctly reached the authentication
gate (401, not the previous origin 403), without touching hosted Supabase.

## Real-room visual refinement

Replaced the reused, rotated homepage `preview-window` with a dedicated CSS
Module. The room now has a responsive watch-area/member-panel layout, a clear
invite action, avatar/host indicators, separate leave action, and designed
entry/error states. Unavailable player/chat features remain explicitly labeled;
no fabricated online status or new backend functionality was added.

Reviewed desktop and 360px screenshots. Browser assertions verify that the real
stage has no transform, stays inside the viewport, has a useful minimum height
and introduces no horizontal page overflow. The initial mobile check caught an
aspect-ratio/min-height overflow; an explicit constrained width fixed it.
Final typecheck/lint/build and 81 unit tests passed; all 30 E2E tests passed.

## LAN invite clipboard correction

The user reported that copying the invite failed on LAN HTTP. Clipboard API
availability requires a secure context (HTTPS/localhost); an HTTP LAN IP can lack
`navigator.clipboard` entirely. The invite now tries the modern API, then a
best-effort temporary-textarea `execCommand("copy")` fallback. This deprecated
method is limited to this compatibility boundary and always cleans up/restores
focus/selection.

If copying is unavailable or denied, an accessible dialog displays a read-only,
selectable invite URL with “เลือกทั้งลิงก์” for Ctrl+C/Command+C or mobile
long-press copy. No false success is shown when both automatic methods fail.
The URL contains only the current origin and canonical room path, never nickname,
query strings or fragments.

Final typecheck/lint/build and all 131 unit tests passed. All 32 browser tests
passed, including simulated Clipboard API absence, fallback cleanup, permission
denial, manual link selection and dialog dismissal on desktop/mobile Chromium.
Automatic OS clipboard writes on the user's actual LAN device remain user-run
acceptance; the browser tests mock clipboard permission/copy results.
