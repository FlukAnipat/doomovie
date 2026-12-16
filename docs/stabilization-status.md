# Stabilization pass — 2026-12-16

## Changed in this pass

- Removed automatic recovery volume fades. Recovery previously set volume to
  zero before PLAYING, and relied on provider events/async volume echoes to
  restore it. A stalled provider could leave the user's real audio at zero.
  Recovery now preserves volume/mute and still suppresses outbound room commands.
- Automatic play is limited to one attempt per canonical action token while the
  provider is pending. Normal sync ticks no longer reissue play every 2 seconds.
  A new room action, visible recovery from a non-buffering state, or an explicit
  local gesture can retry. The one-time supported visible muted-autoplay fallback
  remains; no hidden-play guard or provider-access restriction is removed.
- Added migration 032 for Admin screen-policy compatibility diagnostics. It
  identifies the original whitelist before attempting restore. No runtime RPC
  performs DDL, changes another menu lock, grants account privileges or enables
  screen sharing silently.

## Operator/database steps

1. Confirm actual hosted migration state before applying SQL.
2. For the already-confirmed `23514` screen whitelist failure, review/apply 031,
   then 032. Do not rerun table-creation migrations or the full setup bundle.
3. Reload Admin screen settings, prepare the missing policy if necessary, then
   explicitly unlock. Existing policies and revisions remain unchanged.
4. Run database tests in a working local Supabase instance. Browser fixtures are
   not proof that hosted PostgreSQL executed the migrations.

The compatibility check is specific to this project's named source-key
whitelist. It is not a general SQL constraint analyzer or a remote migration tool.

## Release acceptance still required

- Live PC capture + audio to another physical device, including different networks.
- Full four-viewer bandwidth/CPU acceptance. No TURN relay is configured yet.
- Real Chrome foreground next-track/local-return recovery with diagnostic evidence.
  Hidden next-track autoplay is not added by this pass.
- Safari/iOS/Android real-device checks; responsive Chromium is not a device test.
- Live SQL permissions, reward/favorite idempotency and midnight day rollover.
- Statistics consistency across devices/tabs, and accurate aggregate labels.
- Deploy verification against an identified revision and installed migrations.

No hosted SQL is applied and no production deployment is performed by this pass.
