# OMDb movie information menu

`/room/[code]/movies` searches movie/series metadata without replacing the
persistent player, queue, chat or membership. This is not a playback provider.
Search is explicit (no initial request or typeahead), returns up to 10 entries
per page (1–100), and details use a validated IMDb ID. Data is not translated or
invented; `N/A` becomes missing data, ratings may be absent, and poster failures
have a local placeholder. No trending/new-release list is fabricated.

## Manual setup

1. Activate your key yourself using the provider's email. No activation link or
   actual credential belongs in the repository. Replace keys exposed in chat.
2. Privately set `OMDB_API_KEY` in `.env.local` and Vercel environment settings,
   then restart/redeploy. Do not prefix it with `NEXT_PUBLIC_`.
3. With migrations 001–008 installed, review/run only
   `supabase/migrations/20261214000900_omdb_room_search.sql` once. Never rerun
   `supabase/setup.sql` on an existing project. No hosted SQL is applied by the agent.

`GET /api/omdb` verifies a real registered Supabase user and active room membership
using the caller's token (not a service-role credential). SQL 009 allows 20 calls
per user/minute and 900 app-wide/day UTC. Search and detail calls both count.
These are conservative **application limits**, not a claim about a provider plan;
confirm your actual OMDb allowance/reset schedule in your account. No API request
is made until authentication and the durable database gate pass. The route is
HTTPS-only with a fixed provider host, no redirects, a 10s timeout and bounded
validated responses. It is not a generic proxy.

OMDb requires `apikey` on its own requests. The route never returns/logs raw
upstream errors, exceptions or URLs. Application responses and provider requests
are uncached in this increment. Deployment/infrastructure request logging must
also redact credential-bearing upstream URLs. The key is never sent to Google,
Supabase or image hosts. Posters allow only HTTPS `m.media-amazon.com`, use
no-referrer, and are not proxied or fetched from arbitrary provider-supplied URLs.

Search terms/IDs are sent to OMDb when requested; images go directly to the
poster host. Rate-limit storage keeps user UUID/time/count, not search history;
rows older than 3 days are cleaned on the next call. Leaving the menu cancels
stale client requests; completed upstream work may still consume quota.

The UI credits OMDb and links CC BY-NC 4.0. Official docs say all content is
licensed under that noncommercial license; confirm rights before commercial use.
The patron-only high-resolution Poster API is not used.

References: https://www.omdbapi.com/ and
https://creativecommons.org/licenses/by-nc/4.0/

## Verification

Typecheck, lint, production build, **349 unit tests (25 files)** and **84
desktop/mobile Chromium E2E tests** pass. Tests cover member authentication,
input/ID validation, quota/setup errors, provider error sanitization, N/A/poster
handling, paging/details, request cancellation, player/chat persistence and card
geometry at 320–1920px. Screenshots were reviewed with local metadata/database
doubles. No real key was stored or exercised; activation, hosted SQL execution,
pgTAP (10 rollback assertions), deployment, physical devices and Safari have not
been verified.
