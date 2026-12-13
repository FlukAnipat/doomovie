# Room source pages and optional YouTube search

`/room/CODE` opens YouTube by default. `/youtube`, `/links`, `/netflix`
and `/uploads` share the room layout: menu navigation does not recreate the
player, join again, clear chat drafts or write canonical playback.
Netflix/uploads remain unavailable; HLS remains unsupported.

The navy/green dashboard places the player on the left, a compact YouTube browser
on the right, and chat/members below. Narrow screens stack these without a second
player. Room controls stay underneath the YouTube iframe, not over it; native
sound/fullscreen controls remain available.

Pasted links need **no Data API key or migration 005**. They still pass through
the existing automatic classifier, rights confirmation and browser readiness
checks for non-YouTube media. As requested in the next increment, real room
YouTube selections now go straight to a shared queue without preview or checkboxes;
see `docs/youtube-queue.md` and manual migration 006. Opening YouTube automatically
loads public chart metadata/thumbnails for authorized controllers when configured.
The canonical YouTube source also connects the main playback iframe automatically.
YouTube's existing offscreen playback limitation still applies when scrolling.

## Manual setup (optional search only)

1. In Google Cloud enable **YouTube Data API v3** and create a server API key.
   Restrict the key to this API. Do not use browser-referrer restrictions for a
   server key or assume Vercel has fixed outbound IPs.
2. Set `YOUTUBE_API_KEY` privately in `.env.local` and in Vercel's environment
   variables, then restart/redeploy. Never use a `NEXT_PUBLIC_` name, commit the
   value, or send it in chat. Supabase keys are not Google API keys.
3. For an existing database with migration 004 installed, review and run only
   `supabase/migrations/20261211000500_youtube_search_limits.sql` in SQL Editor.
   **Do not rerun `supabase/setup.sql` on an existing project.** That bundle is
   for new projects only. No hosted SQL is applied by this implementation.

Without configuration the search form explains the missing setup. A configured
key with missing SQL produces an actionable search error; pasted links still work.
An authorized registered room controller gets the chart automatically without a
search-consent checkbox. Search automatically sends the current valid 2–100 character
query after 500 ms without edits. Enter/the search button submits immediately and
cancels the delayed submit; IME composition waits for completion. With migration
007, active registered room members may search and enqueue without receiving
shared playback authority. Older 005/006 installs retain their older controller
gate until 007 is applied; see `docs/youtube-queue.md`.
Opening the YouTube browser automatically loads the Thai music chart using official
`videos.list` (`chart=mostPopular`, `regionCode=TH`, `videoCategoryId=10`).
This is YouTube's regional music chart, not room history or personalized
recommendations. Only returned embeddable videos are shown. Duration and view
counts come from `contentDetails`/`statistics`, never invented; search results
without those fields omit them. Unavailable charts produce an empty/error state,
not fake fallback music.

## Safety, quota and retention

- Each search verifies the Supabase user and database room-control permission
  before provider access, even when the provider result is cached.
- SQL limits are durable and atomic: 20 attempts/user/minute and a conservative
  global cap of 80 accepted app requests per Pacific calendar day, **including
  cache hits**. These are app limits, not measured provider billable usage.
  Review the cap against the project's actual Cloud Console quota.
- Official `search.list` and `videos.list` only: video/embeddable results, maximum
  10, 2–100 character search queries, bounded deadlines and validated fields.
  Provider public results cache for one hour via Next's Data Cache; authorization
  and app API responses are never cached. No playlist imports, scraping,
  stream discovery or proxying are added; the room queue uses migration 006.
- API key is sent only in Google's documented `X-Goog-Api-Key` header.
  Errors do not echo provider bodies or secrets.
- Counters store user IDs/window/count and a global daily bucket, not query text;
  stale counter rows are deleted on a later search after three days.
  Search terms/result metadata may remain in the server cache until expiration
  or cache eviction. Thumbnails load directly from `i.ytimg.com` automatically.
  Leaving the YouTube page cancels pending browser requests and clears local
  results; it does not undo requests already delivered. Reopening it loads once
  again. Clearing the query restores the chart after 500 ms; a single character
  does not search. Player ticks and ordinary rerenders do not reload results.
  Query changes abort previous requests and timers; stale responses cannot overwrite
  the latest results. Navigation cancels pending typeahead.

`supabase/tests/database/youtube_search_security.test.sql` contains rollback-only
pgTAP checks for a database with 005 installed. Unit/E2E provider responses use
local doubles; passing them does not verify a real API key, Google quota or
hosted SQL.

The same migration 005 limiter applies to chart loads; **no additional SQL** is
needed for the dashboard update. A chart load counts toward the existing app
request cap even when cached. The provider chart has no polling/background refresh.
It is distinct from the room's shared queue; favorites, history, reactions and
extra permissions are not added.

## Increment verification

- The dashboard increment passed typecheck, lint, 294 unit tests (21 files),
  production build and 50/50 desktop/mobile Chromium tests. Navigation checks
  retain the actual iframe DOM node, one room join, zero browsing playback writes
  and the chat draft. Automatic charts without a checkbox, explicit search,
  read-only guests are covered. The later direct queue replaces preview-consent
  coverage for real-room YouTube; see the queue documentation.
- Desktop/mobile source-page screenshots reviewed; changed files pass Prettier
  and `git diff --check`. Repository-wide `format:check` still reports pre-existing
  formatting in `src/app/manifest.ts` and `src/components/ui/brand.tsx`.
- Real Google search credentials and live database/pgTAP execution are not
  verified. No deployment, hosted SQL or account settings were changed.
