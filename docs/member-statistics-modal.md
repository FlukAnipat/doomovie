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
