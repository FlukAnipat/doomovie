# Admin and profile management (SQL 010 / 013 / 014)

Existing projects: review and apply `supabase/migrations/20261214001000_admin_profiles.sql`
**after 009** using the trusted SQL Editor. Never rerun `supabase/setup.sql` on
an existing project. No migration is applied to hosted Supabase by the app.
After existing migrations through 012, apply
`supabase/migrations/20261214001300_account_roles.sql`, then
`supabase/migrations/20261214001400_admin_console.sql`.
Migration 013 adds an `admin` / `user` role column to `public.account_profiles`.
Migration 014 enables the full console, member management and search switches.

Grant the first administrator only from trusted SQL, using the account UUID
from Supabase Authentication (no password or key is needed):

```sql
update public.account_profiles set role = 'admin' where id = 'ACCOUNT-UUID-HERE';
-- Revoke immediately, including already logged-in sessions:
update public.account_profiles set role = 'user' where id = 'ACCOUNT-UUID-HERE';
```

### Username-only operator-created account

The operator can create a new username/password account without asking for a
personal email. `scripts/create-admin-account.mjs` uses the official Auth Admin
API and a unique reserved `@accounts.doomovie.invalid` identifier internally,
pre-confirms it and never sends email. Normal users still use the ordinary
registration form. There is no email password recovery for this account.

Set `ADMIN_ACCOUNT_PASSWORD` temporarily in your terminal environment (not in
source control or public `NEXT_PUBLIC_*` variables), then run:

```powershell
node --env-file=.env.local scripts/create-admin-account.mjs --username admin
Remove-Item Env:\ADMIN_ACCOUNT_PASSWORD
```

The command refuses existing usernames and never resets anyone's password.
It prints the new account's one-time private role grant for the trusted SQL
Editor. Until that grant is applied, the account can log in but is **not** an
administrator. Creating a user through Auth does not confer database privileges.
No password is baked into the app, and no self-promotion endpoint is added.
Use a strong temporary password and replace any password shared in chat.

For the specifically intended `admin` username, the trusted project owner can
grant it without copying an account UUID:

```sql
update public.account_profiles
set role = 'admin'
where username = 'admin';
```

Review that this is the account you intend to authorize; this is a manual
operator action, never part of app startup, registration or a public endpoint.

The role is never taken from editable user metadata, local storage or a posted
profile field. Every settings read/write checks `account_profiles.role`.
New accounts always default to `user`. Existing grants from the old
`private.app_admins` table are copied during 013; that table is retained as an
archive and is no longer an authorization source. Do not use the old INSERT
grant command after 013. The role column is also protected by a trigger even if
direct profile-edit privileges are broadened later.
The `/admin` shell has no sensitive data; non-admins cannot retrieve its settings
or execute its writes even when calling RPCs directly. Version checks prevent
concurrent administrators overwriting newer settings.

After successful login, verified administrators go directly to `/admin`,
including when returning to `/login` with an existing session. Admin status
comes from the protected `my_profile` RPC, never the username `admin` or
editable metadata. Administrators intentionally land in their dedicated area
even with an incoming room return URL. Members keep the original safe room/lobby
destination. Profile lookup is bounded to eight seconds and setup/network errors
fall back without blocking ordinary login; every admin action still checks its
own database permissions. Creating the username alone does not grant this role.
The lobby also checks before mounting its room controls, so a persisted admin
session or direct `/lobby` navigation returns to `/admin` without briefly
showing room-creation cards.

The rightmost profile button appears in the lobby and persistent room header.
It opens an accessible dropdown first (outside click/Escape close, arrow-key
navigation and focus return). The menu offers Profile, logout,
and an Admin link only for a verified admin. Missions, rewards, cosmetics and
coins remain explicitly disabled placeholders, not links to unrelated games.
Selecting Profile opens the existing editor. Logout is consolidated into this
menu instead of duplicating a lobby header action.
The editor is capped at 440px, with a compact **เลือกรูป** button instead of a
full-width native file field. Its hidden native input keeps the existing file
validation/storage boundary; the selected filename truncates visually with a
full-name tooltip. File help is concise and the picker stays disabled when
uploads are locked. Other shared dialogs keep their original size.
It uses a compact navy badge with a neutral circular avatar, white display name, chevron
and a second statistics line. The name/avatar load on mount and refresh when
the profile opens or saves. Level and coins show `—`, not invented balances,
until the reward system exists. Default names are white without effects, including
in the profile dialog. No gold/purchased frame or name color is applied by default.
Long names truncate in the header with a full-name tooltip. Failed/missing SQL keeps a usable fallback
button; setup errors remain inside the dialog. The standalone room back arrow
is removed. Use the doomovie brand to return directly to the account lobby;
no duplicate room-selection menu item remains.
Opening the menu or profile editor does not navigate or unmount room playback/chat. Display names do not
change login usernames or the existing room nickname. Avatar uploads can be
locked in Admin; storage RLS enforces the lock, not just a disabled input.
Announcements appear on the account lobby and inside profiles after reopening;
they are never placed over a video.

Avatars are private and owner-readable only in this increment. The browser
decodes JPEG/PNG/WebP up to 5 MB, center-crops/re-encodes to 256px WebP, removing
original metadata; the private bucket accepts WebP up to 256 KiB only. Stored at
`USER-ID/avatar.webp`, replacing the same object without orphan growth. Signed
display URLs last five minutes; reopen the profile to refresh. SQL and storage
enforce ownership independently. MIME restrictions are not a malware scanner.
The app never renders SVG or arbitrary submitted image URLs.

Level, missions, coins, achievements, rewards, frames and shop remain explicitly
unavailable. No fake balances or client-issued admin privileges are introduced.
Further server-authoritative reward accounting is a separate increment.

Security regression SQL: `supabase/tests/database/admin_profiles_security.test.sql`.
If `/admin` returns permission denied, the logged-in account's profile role is
not `admin`; creating the username `admin` never promotes a user.
The denied page uses a plain-language message asking the user to contact an
administrator. Grant SQL, account UUIDs and migration instructions are not
displayed in the app; the trusted project owner uses this document instead.
Missing RPC/schema errors also show a friendly unavailable message. No raw
provider errors or credentials are displayed. Hosted role/deployment state
cannot be inferred from a screenshot or repaired by a frontend change.
Hosted SQL, pgTAP, real storage upload and live admin grant/revoke still require
verification after manual installation. Browser tests use local API doubles.

Local verification: typecheck, lint, production build, **365 unit tests** (29
files) and **102 desktop/mobile Chromium E2E tests** pass. New browser tests cover
image re-encoding/upload handoff, profile edits, locked uploads, direct admin
denial, safe unavailable messages, settings saves and stale-revision recovery.
Dropdown tests cover disabled features, verified-role navigation, keyboard
opening/Escape/focus return and bounds at 320px. Names are tested as plain white
in the header/editor; long names truncate without horizontal overflow. Profile/Admin screenshots
were reviewed on desktop and mobile. This does not execute hosted RLS/SQL.
Login regressions cover direct admin landing, existing-session restoration,
admin-over-invite landing and a member named `admin` retaining ordinary access.

## Dedicated console

The console uses a fixed **ผู้ดูแล** badge, not a personal display-name editor.
Overview counts are read from the server; unavailable counts show `—`, never
invented zeros. Accounts can be searched/paged and their admin/user role changed
after confirmation. Each mutation rechecks the actor after a serialized lock,
rejects stale expected roles, disallows self-demotion and records a private
90-day role-change audit. Passwords, emails, private chat and room playback
sources are not returned. Room browsing is metadata-only; existing owner-only
room edit/deletion permissions are unchanged.

Avatar uploads, YouTube search and movie discovery have dedicated switches.
Search switches are checked in the same authenticated room-access RPCs as their
existing quotas; disabled requests do not contact providers or consume quota.
Pasted YouTube playback and an already-playing source are not stopped.
The new client retains basic announcement/avatar settings when 014 is absent;
advanced lists/counts/switches remain safely unavailable until installed.
Reward/shop configuration will be added only with a real rewards backend.

## Administrator access and manual feature policies (015)

Apply `20261214001500_admin_feature_access.sql` after 014. Administrators can
use the **ใช้งานห้อง** entry to create/join rooms without the ordinary lobby
redirect. This entry verifies server authorization first; all room permissions,
five-member limits, quotas and owner-only operations still apply.
Search/avatar locks apply to members; verified admins retain their own testing
access. No admin override reads another account's private avatar or bypasses
private room membership/playback authorization.

The **ภารกิจและร้านค้า** section persists independent lock policies for check-in,
app time, levels, shop, inventory and leaderboard. Operators can lock/unlock these
in advance. These services are explicitly marked unimplemented; saving an unlock
does not open a fake service or mint rewards. Actual reward rules, balances,
economy configuration and purchases still require the real rewards implementation.

## Source-specific menus (016)

Apply `20261214001600_admin_source_menus.sql` after 015. The console has separate
YouTube, Netflix, URL/direct-video, video-upload and movie-information menus,
matching every existing room source section. Each has a persisted, revision-checked
member-access policy plus a truthful capability summary. Netflix and video uploads
remain unimplemented even when their future access policy is unlocked.

URL locks are enforced by `set_room_source`; YouTube locks gate new queue admission,
direct source admission and search; movie locks gate metadata discovery. Existing
playback/queue advancement is not stopped. Admin testing exceptions never bypass
membership, host-only playback rules, quotas or URL validation. No source-site
fetching, stream extraction, proxy, Netflix playback adapter, HLS adapter or new
provider integration is introduced.
