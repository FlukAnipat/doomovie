# Approved next flow — accounts, room lobby and source pages

The user requested and clarified this flow after the Step 7b fixes:

1. Register with **username, email, password, confirm password**.
2. Log in with **username or email, plus password**. Google OAuth is not requested.
3. After login show only the room lobby: create a room / join an existing room.
4. Inside a room, default to a dedicated **YouTube** page. Other providers have
   separate pages/menu entries, not one long source form. Existing room invite
   links must continue to work through the login/lobby flow.
5. YouTube search belongs **inside the room**, not on the login/home page.
   Pasting a link still works without a Data API key.

Account Login/registration/lobby is now implemented separately; see
`docs/accounts.md` for required manual setup and verification. Separate source
pages and optional YouTube Data API search are implemented in the next increment;
see `docs/youtube-search.md` for setup and limits.

## Account/security implementation gates

Keep Supabase Auth as the password/session authority. Do not implement password
hashing in a public profile table or expose email resolution through an
anonymous/public RPC. Username login requires a validated unique username
registry and a server-only resolution path to Supabase's email/password login.
Use generic credential errors and durable rate limiting before resolution;
an in-memory map alone is not a Vercel-safe brute-force defense.

No client service-role/secret key, no `NEXT_PUBLIC_` secrets, no passwords/API
keys logged or committed. Document required server credentials for the user to
configure privately; never ask for them in chat. Database changes must be a
reviewable migration/manual SQL Editor step; do not apply them to the hosted
project automatically. Define account/email confirmation and callback behavior
before enabling the new login flow.

Existing anonymous host identities need a deliberate transition/upgrade path;
silently replacing their session would lose access to existing hosted rooms.
Room membership/RLS and host-only playback authority still apply after login.

## Source pages

Later explicit user amendment: real-room YouTube must connect automatically and
use a one-click shared queue without rights/consent checkboxes, URL-check buttons
or playable preview. This supersedes the YouTube admission UI gates below,
not URL safety, room authorization, browser autoplay restrictions or the external
media boundary. See `docs/youtube-queue.md` (migration 006).

Latest user amendment (007): registered members may search/enqueue and remove
their own waiting entries; the owner retains all shared playback and queue
management controls, including removing the current track. Display the actual
server-derived adder and push private queue updates immediately. This supersedes
the older controller-only search/enqueue policy, not membership/authority checks.

Keep one shared room/player/realtime lifecycle across provider-menu navigation,
so changing pages alone does not destroy an iframe or mutate canonical source.
Only explicit, authorized source admission changes the room source. Reuse the
existing classifier, rights/consent checks and real preview readiness. Keep
Netflix, uploads and HLS visibly unavailable until their implementation stages;
separating their pages is not approval to bypass or implement them.

## YouTube Data API v3

Use only official Google/YouTube endpoints from the server. Configure
`YOUTUBE_API_KEY` privately, restricted to YouTube Data API v3. Do not request
static-IP restrictions for dynamic Vercel egress as though it were fixed.

Search requires a verified authenticated session and room membership, validated
query (at most 100 characters), durable per-user rate limiting, bounded request
deadline, `part=snippet`, `type=video`, `videoEmbeddable=true`, and at most ten
results. Return a validated minimal result shape, not arbitrary upstream JSON.
Escape titles as text; only allow official thumbnail domains. A result is not
a guarantee of playback rights, regional availability or embedding permission.

Cache eligible public search results for a bounded period (planned one hour);
do not cache authorization decisions/passwords or treat per-process state as a
global cache. Distinguish unavailable configuration, quota exhaustion, rate
limiting and transient upstream errors with actionable Thai messages, without
including the key/upstream request URL in client errors.

No key is needed for the existing IFrame API/paste-link flow. Missing Data API
configuration should disable search gracefully, not break playback.
Playlist browsing/import is not yet in scope.

Official references checked:

- https://developers.google.com/youtube/v3/docs/search/list
- https://developers.google.com/youtube/v3/determine_quota_cost

The current quota-cost document describes **100 search.list calls/day in its
own quota bucket, costing 1 per call**, plus 10,000 units/day for other endpoints.
Do not hard-code the older “100 units from a shared 10,000-unit pool” assumption.
The project's actual Cloud Console quota remains authoritative; every extra
page/search consumes quota, and cached results do not remove the need to limit
abusive callers.
