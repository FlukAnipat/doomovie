# Member statistics modal

Profile menu → **สถิติสมาชิก** now opens a normal modal without navigating,
remounting the room player, or leaving the room. `/statistics` is retained only
for existing bookmarks, with the same modal and server-authorized reads.

## Compatibility/error fix

An older `member_statistics` response without `preferences` can render its valid
aggregate rows. The UI does not invent blank preferences and write them back:
the preference form is unavailable until the server supplies the caller's data.
Malformed counters/pages produce a readable Thai error, never raw Zod internals.
Access failures clear existing rows rather than displaying stale private content.

## Metrics

- Rank is page offset + row position, ordered by approximate visible-app time.
- Time includes visible app heartbeat intervals, not hidden-tab audio or verified
  listening. Durations below an hour show minutes instead of rounded zero hours.
- Completed songs are room activities: no Skip, duplicate video/day or claims
  that every member heard the audio.
- Migration 034 computes each member's top completed video by distinct completed
  days. Titles are preserved for eligible future room completions. Older entries
  can use that member's bookmark title; unknown titles link to the official video
  without inventing a label or scraping playback pages.
- Genre and favorite artist remain explicitly self-reported. This pass does not
  infer actual artists from channel/video titles or implement artist play charts.

## Installation/verification

Review/apply `supabase/migrations/20261216003400_member_statistics_details.sql`
after 033 and deploy the UI. Do not blindly rerun `supabase/setup.sql` on hosted DB.
Without 034 the modal remains compatible with existing valid aggregate payloads,
but top-song details are absent. No historical listening is fabricated.

The SQL tests verify daily completion eligibility/dedup, metadata privacy,
aggregate frequency, explicit preferences and lock enforcement. Local Docker is
required to run them. Browser fixtures alone are not proof of hosted installation,
cross-device accuracy or real audible playback.

## Profile presentation (035)

Review/apply `20261216003500_statistics_profile_presentation.sql` after 034 for
real profile photos, owned/equipped name colors, frames/effects and public level.
No balance, XP total, roles, email or standalone account ID is returned.
Canonical private avatar paths inherently contain an account UUID, just like
existing room profile avatars; they are not used as an authorization claim.

While statistics is unlocked, authenticated non-anonymous statistics readers may
sign the currently stored canonical profile avatar of registered members,
including members outside their room. This is an intentional extension of avatar
visibility for this member directory; unrelated files remain private.
The bucket stays private and URL signing is still authorized by Storage RLS.
Existing owner/room access policies remain unchanged.

The UI batch-signs at most 25 visible-page avatars for 120 seconds and caches them
for 90 seconds while open. Locking statistics prevents new directory reads/signs;
already-issued URLs can remain valid until expiry. Closed modals stop updating.
Failed/missing photos show a neutral avatar; missing/unknown cosmetic values never
grant fake decorations. Legacy responses without presentation still work.

Rank 1–3 badges are visual rank indicators, not purchased cosmetic frames.
Name effects use the same subtle glow/underline appearance as account cosmetics,
without flashing or mandatory animation. Default names remain white.

## Level progress (036)

Apply `20261216003600_statistics_level_progress.sql` after 035. Rank is now
before the photo, level below it. Progress uses real reward-wallet XP and the
administrator's existing base/step settings; it does not grant XP or change levels.
With defaults, Lv.1→2 requires 100 XP, Lv.2→3 another 150, then 200, 250, etc.
The bar shows XP within this level, not lifetime XP against a per-level target.
Level 100 is the existing cap. Older payloads show no fabricated progress.
The directory now intentionally includes public cumulative XP/level thresholds;
coins, ledger and private authorization data remain unexposed.
