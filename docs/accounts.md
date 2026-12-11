# Account Login / registration / room lobby

## Implemented UI

- `/` and `/login`: username-or-email + password Login.
- `/register`: username + email + password + confirm password.
- `/lobby`: create / join a room, and local-session logout.
- Real-room invite links require verified registered Auth users, then return to
  the original room code. The mock demo remains public.
- No new automatic anonymous sign-ins. Existing temporary identities are retained
  until the user explicitly links/registers or acknowledges switching accounts.
- In-room YouTube search and separate provider pages are **not** in this increment.
  See `docs/accounts-room-ui-plan.md` for that remaining scope.

## Required setup on the existing hosted project

Nothing below was run automatically. Review the target project yourself.

1. In Supabase SQL Editor run the **entire new migration only**:
   `supabase/migrations/20261211000400_accounts.sql`.
   Do **not** rerun `supabase/setup.sql` on the existing project.
2. Keep Email/password Auth enabled. Set the provider's minimum password length
   to **8** to match the user's chosen form policy. Keep **Confirm email** enabled for real use.
   Configure SMTP/email limits for production. For converting existing temporary
   hosts, enable **Manual linking** in Auth provider settings.
3. In Auth URL Configuration allow your exact trusted origins/redirects, e.g.
   `http://localhost:3000/login`, `http://localhost:3000/register`,
   `http://192.168.137.1:3000/login`, `http://192.168.137.1:3000/register`,
   `http://172.16.100.232:3000/login`, `http://172.16.100.232:3000/register`,
   and the real HTTPS production equivalents. Include their query-bearing
   redirects under the provider's supported URL matching rules; do not use a
   blanket wildcard across unrelated hosts. Site URL should be the appropriate
   trusted site, not an arbitrary value from a request.
4. Privately add `SUPABASE_SECRET_KEY` (new `sb_secret_…` server key) to
   `.env.local` / Vercel environment settings, then restart the application.
   It must belong to the **same project** as the existing public URL/key.
   Do not prefix it with `NEXT_PUBLIC_`, paste it into chat, or commit it.
   This high-privilege key is used only by fixed server account RPCs. It never
   reaches browser bundles. No service key or database password is needed in SQL.
5. Verify `/api/auth/status` returns `{"ready":true}`. Until setup is complete,
   the real forms remain visible and show an actionable setup error rather than
   pretending Login succeeded.
   A false result includes a non-secret reason: `server_config` means the server
   secret is missing/invalid, `account_sql` means the readiness RPC is missing,
   and `account_connection` means the configured server could not complete the
   check. The form has a bounded check deadline and never leaves its submit
   button disabled just because this check is pending.
6. Run `supabase/tests/database/accounts_security.test.sql` in SQL Editor for
   account assertions, then the refreshed room regression diagnostics
   `supabase/diagnostics/rooms_security.sql`. Each is rolled back. These SQL
   assertions were supplied but **not executed against the hosted database** by
   the agent. The original 88 room fixtures now represent registered users;
   the new account assertions cover anonymous create/join rejection.

After migration, regenerate database types through the project's existing
`pnpm db:types` workflow when authorized. Until then, existing generated room
types are untouched. The new isolated server RPC boundary validates primitive
results at runtime rather than fabricating generated hosted types.

## Register and confirm

New accounts are created by the Supabase browser SDK, with a validated username
in metadata. A database trigger atomically normalizes/reserves that username;
uniqueness cannot be bypassed by two concurrent signups. Username is immutable,
ASCII a–z/0–9/underscore, 3–20 characters. Password is 8–128 characters and is
never trimmed, persisted by the form, or copied into a profile table.

With email confirmation enabled, registration shows a neutral “check email”
message and does not admit the user into a room. Supabase's session handling
processes the trusted confirmation return URL; account gates verify `getUser()`
instead of trusting a query parameter or browser user metadata.

### Existing anonymous owners

Do not log out or clear storage if you still need an old anonymous owner's ID.
Use the **same browser and origin** that still holds that session. Switching
from `192.168.137.1` to `172.16.100.232` is a different origin; browser storage
does not move automatically, and the app cannot reclaim an inaccessible old
anonymous identity or transfer ownership without proof.
On `/register`, the app links **email and username to that same user**, sends
verification, and discards the initial password. Supabase requires verifying the
email **before** adding a password to an anonymous identity. The email link
returns to `/register?complete=1`; enter password/confirmation again there.
Only a verified permanent user with confirmed email can finish. The session is
then refreshed. Room ownership is not reassigned or merged.

Logging into a different existing account requires an explicit acknowledgement
of the old temporary-account ownership risk. The app does not silently transfer
another user's rooms or store the old refresh token as a recovery shortcut.

## Server Login boundary

`POST /api/auth/login` validates same-origin JSON and reads at most 2048 bytes.
All email and username logins consume durable PostgreSQL attempt buckets before
lookup/authentication: 10 attempts/identity and 30/network per ten minutes.
Keys are HMAC digests, not raw addresses. They are deleted after one day when a
subsequent login request runs cleanup. Key rotation resets these keyed buckets.

The username-to-email function is executable **only by service_role**, not by
anon/authenticated clients. Both unknown accounts and wrong passwords use the
same neutral error. Successful responses contain only the access/refresh pair,
with `Cache-Control: no-store`; there is no raw email-resolution endpoint.
The browser SDK stores the returned session through `setSession()` and verifies
the user before redirecting.

Only Vercel's ingress IP header is trusted when running on Vercel. For localhost
or an unconfigured non-Vercel proxy, the network bucket is intentionally shared
and fail-closed; do not trust arbitrary X-Forwarded-For headers to evade limits.
A deployment to another proxy requires an explicit trusted-ingress design.
Enable provider CAPTCHA/email rate limits for signup abuse protection before
public release; the app does not claim to replace Supabase's Auth safeguards.

Room RLS/playback authorization still use database identity/membership, not the
UI gate. The migration rejects new room/membership inserts for anonymous users
using `auth.users.is_anonymous`, not editable metadata/stale claims. Existing
rows/host IDs are not deleted. Legacy memberships may remain authorized at the
database layer until explicitly revoked; the new web UI requires registration.

## Transport and limitations

Use `npm run lan` only on a trusted private network with **test passwords**.
LAN HTTP does not encrypt credentials. Real accounts/public service require
HTTPS; the Login form warns when opened over LAN HTTP. The script does not
modify the firewall, router or OAuth/email provider settings.

No reset-password screen, account deletion UI, YouTube Data API key, playlist
browser, Netflix/HLS adapter or new dependency is included here. Retention/
deletion/contact policy and broader security/public-release review are still
required. No real credentials or hosted signup/login mutation were tested by
the agent; browser tests use local SDK/Auth doubles.

## Vercel configuration (separate from local files)

`.env.local` is local and intentionally not committed/uploaded. Configure
**Project → Settings → Environment Variables** on Vercel before building:

- `NEXT_PUBLIC_SUPABASE_URL`: the actual HTTPS Supabase project origin.
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`: the actual `sb_publishable_…` public key.
- `SUPABASE_SECRET_KEY`: the `sb_secret_…` server-only key for account Login.

The first name starts with **NEXT_PUBLIC**, not `EXT_PUBLIC`. Do not paste masked
`xxx` example values, wrap values in quotes, or use a secret/service key as a
public key. Select the deployment environment actually in use (Production, or
Preview when applicable), save, then **Redeploy**. Public variables are inlined
at build time; changing settings does not update an already built deployment.
Do not fix missing Vercel values by committing `.env.local`, hard-coding keys or
removing startup validation.

Set Supabase Auth Site URL/allowed confirmation redirects to the deployment's
actual trusted HTTPS domain as well; LAN/local redirects alone are insufficient.

## Local verification

- Typecheck, lint (zero warnings), production build, formatting: passed.
- 272 unit tests in 20 files passed.
- All 44 desktop/mobile Chromium E2E tests passed.
- Account tests cover eight-character passwords, neutral credential failures,
  private username lookup boundary, rate-limit rejection, missing setup, safe
  invite redirects, signup confirmation, logout and legacy identity linking.
- Reviewed Login/register on the user-provided LAN address without real Auth
  mutations; the button is enabled and reports the actual setup problem.

The first browser runs caught ambiguous alert selectors (Next's route announcer)
and a mobile header link hidden by pre-existing global CSS; those are fixed.
The upgrade double now matches query-bearing `updateUser` URLs and aborts
unexpected Auth requests instead of falling through to an external provider.
These tests are not a substitute for the user's hosted SQL assertions or an
actual email/confirmation/registration acceptance test after setup.
