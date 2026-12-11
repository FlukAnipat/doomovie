# Room source pages and optional YouTube search

`/room/CODE` opens YouTube by default. `/youtube`, `/links`, `/netflix`
and `/uploads` share the room layout: menu navigation does not recreate the
player, join again, clear chat drafts or write canonical playback.
Netflix/uploads remain unavailable; HLS remains unsupported.

Pasted links need **no Data API key or migration 005**. They still pass through
the existing automatic classifier, rights confirmation and browser readiness
checks. YouTube requires separate local playback consent and a playable preview.
Search selection only opens that admission dialog; it never directly changes
the room. Browsing menus does not contact third-party media providers.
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
An authorized registered room controller must explicitly consent before submitting
a search or loading result thumbnails. Default read-only viewers cannot search
or admit sources; shared-control rooms use the existing room-control policy.

## Safety, quota and retention

- Each search verifies the Supabase user and database room-control permission
  before provider access, even when the provider result is cached.
- SQL limits are durable and atomic: 20 attempts/user/minute and a conservative
  global cap of 80 accepted app requests per Pacific calendar day, **including
  cache hits**. These are app limits, not measured provider billable usage.
  Review the cap against the project's actual Cloud Console quota.
- Official `search.list` only: video/embeddable results, maximum 10,
  2–100 character queries, bounded deadlines and validated response fields.
  Provider public results cache for one hour via Next's Data Cache; authorization
  and app API responses are never cached. No queues, playlists, scraping,
  stream discovery or proxying are added.
- API key is sent only in Google's documented `X-Goog-Api-Key` header.
  Errors do not echo provider bodies or secrets.
- Counters store user IDs/window/count and a global daily bucket, not query text;
  stale counter rows are deleted on a later search after three days.
  Search terms/result metadata may remain in the server cache until expiration
  or cache eviction. Thumbnails load directly from `i.ytimg.com` after consent.
  Turning search consent off clears local results and cancels pending requests;
  it does not undo requests already delivered.

`supabase/tests/database/youtube_search_security.test.sql` contains rollback-only
pgTAP checks for a database with 005 installed. Unit/E2E provider responses use
local doubles; passing them does not verify a real API key, Google quota or
hosted SQL.

## Increment verification

- `pnpm check`: typecheck, lint, 291 unit tests (21 files), production build pass.
- `pnpm test:e2e`: 50/50 desktop/mobile Chromium tests pass. Navigation checks
  retain the actual iframe DOM node, one room join, zero browsing playback writes
  and the chat draft. Search/preview consent and read-only guests are covered.
- Desktop/mobile source-page screenshots reviewed; changed files pass Prettier
  and `git diff --check`. Repository-wide `format:check` still reports pre-existing
  formatting in `src/app/manifest.ts` and `src/components/ui/brand.tsx`.
- Real Google search credentials and live database/pgTAP execution are not
  verified. No deployment, hosted SQL or account settings were changed.
