# Daily music activity and member statistics

Apply migrations 027 after 026, then 028. Do not rerun the full setup bundle on an
existing database. No hosted migrations are applied automatically.

## Daily music

The daily dialog adds two **non-reward** progress cards. Listening target is three;
enqueue target is a deterministic daily draw of 2–5 using account ID and Bangkok
date on the server. Reopening, other devices and tabs cannot reroll it. The
existing check-in coins/XP remain independent of playback.

Only successful authorized queue admissions count, once per video/account/day.
Retries, repeated videos and failed writes do not add progress. The ordinary
host-only finished queue transaction records a completion for registered members
present since track admission, after at least 60 seconds. Skip is excluded.
The outgoing queue item must match its recorded session. No client accepts an
owner, day, count, genre or duration for activity credit.

These are room participation statistics, **not proof of listening, audibility,
foreground playback or verified YouTube watch duration**. A host can report
completion; provider ENDED events cannot be cryptographically verified. This is
why these activities never grant currency, XP, achievement credit or purchases.
Existing songs before installation are not backfilled. Replaying a video on a
different day can count again. Final clearing and default opt-out random mode
are unchanged.

## Statistics

`/statistics` requires a registered account and the Admin “สถิติสมาชิก” feature
(`leaderboard`) to be unlocked. It paginates all non-anonymous profiles, 25 per
page, by app time then stable ID. Payloads expose display name, own-row marker,
aggregate visible-app seconds, completion count and explicit preference fields.
No IDs, emails, roles, private favorites or per-video histories are returned.

The separate Admin `app_time` switch gates presence collection. A visible app
sends an authenticated heartbeat every 30 seconds; only the server computes
elapsed time, accepting gaps up to 45 seconds and serializing by account.
Parallel tabs do not multiply wall-clock time. Background tabs and long network
gaps do not accumulate time; closing/navigation can lose part of an interval.
This is approximate app display time, not listening time or guaranteed human
activity. It starts after installation, never retroactively, and grants no
rewards. Tracking failure never blocks the main app.

Genre/artist fields are **explicitly self-reported preferences**, not an inferred
listening classification or guessed from YouTube channel/title. Users are told
these values are visible to members and can clear them by saving empty fields.
Authenticated users can edit only their own fields. Unavailable data says
“ยังไม่มีข้อมูล”. Inferring actual listened genres/artists would require separately
approved accurate metadata; no scraping, extraction or private favorite access
is added.

## Playback regression

App-issued seeks can generate provider PAUSED transitions. A short seek-transition
guard suppresses interpreting those as native room pause commands while retaining
local reconciliation; native clicks after settling remain supported. A previous
source's browser autoplay rejection no longer blocks every later source forever:
a changed source gets a fresh supported playback attempt. Revisions of the same
blocked source still require a gesture, preventing retry loops. Browser autoplay
policy may still require a local tap or muted fallback.

Local unit/browser doubles do not prove hosted SQL runtime or official-device
playback. Run database tests with a functioning local Supabase/Docker instance.
