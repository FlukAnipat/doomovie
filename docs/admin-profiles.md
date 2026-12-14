# Admin and profile foundation (SQL 010)

Existing projects: review and apply `supabase/migrations/20261214001000_admin_profiles.sql`
**after 009** using the trusted SQL Editor. Never rerun `supabase/setup.sql` on
an existing project. No migration is applied to hosted Supabase by the app.

Grant the first administrator only from trusted SQL, using the account UUID
from Supabase Authentication (no password or key is needed):

```sql
insert into private.app_admins(user_id) values ('ACCOUNT-UUID-HERE');
-- Revoke immediately, including already logged-in sessions:
delete from private.app_admins where user_id = 'ACCOUNT-UUID-HERE';
```

The role is never taken from editable user metadata, local storage or a posted
profile field. Every settings read/write checks the private database role table.
The `/admin` shell has no sensitive data; non-admins cannot retrieve its settings
or execute its writes even when calling RPCs directly. Version checks prevent
concurrent administrators overwriting newer settings.

The rightmost profile button appears in the lobby and persistent room header.
It uses a compact navy badge with a gold circular avatar, display name, chevron
and a second statistics line. The name/avatar load on mount and refresh when
the profile opens or saves. Level and coins show `—`, not invented balances,
until the reward system exists. Failed/missing SQL keeps a usable fallback
button; setup errors remain inside the dialog. The room's home link is now
icon-only, retaining its accessible label and original destination.
Opening it does not navigate or unmount room playback/chat. Display names do not
change login usernames or the existing room nickname. Avatar uploads can be
locked in Admin; storage RLS enforces the lock, not just a disabled input.
Announcements currently appear inside profiles, not globally over the player.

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
Hosted SQL, pgTAP, real storage upload and live admin grant/revoke still require
verification after manual installation. Browser tests use local API doubles.

Local verification: typecheck, lint, production build, **350 unit tests** (25
files) and **86 desktop/mobile Chromium E2E tests** pass. New browser tests cover
image re-encoding/upload handoff, profile edits, locked uploads, direct admin
denial, settings saves and stale-revision recovery. Profile/Admin screenshots
were reviewed on desktop and mobile. This does not execute hosted RLS/SQL.
