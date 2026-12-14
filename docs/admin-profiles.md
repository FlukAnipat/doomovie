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
If `/admin` returns permission denied, the logged-in account has no active row
in `private.app_admins`; installing migration 010 does **not** promote any user.
The denied page shows a grant SQL snippet for the verified account UUID, for the
trusted project owner to review/run manually. It never executes that SQL.
Missing RPC/schema errors instead show migration setup guidance. No raw
provider errors or credentials are displayed. Hosted role/deployment state
cannot be inferred from a screenshot or repaired by a frontend change.
Hosted SQL, pgTAP, real storage upload and live admin grant/revoke still require
verification after manual installation. Browser tests use local API doubles.

Local verification: typecheck, lint, production build, **355 unit tests** (26
files) and **92 desktop/mobile Chromium E2E tests** pass. New browser tests cover
image re-encoding/upload handoff, profile edits, locked uploads, direct admin
denial, missing SQL setup guidance, settings saves and stale-revision recovery.
Dropdown tests cover disabled features, verified-role navigation, keyboard
opening/Escape/focus return and bounds at 320px. Names are tested as plain white
in the header/editor; long names truncate without horizontal overflow. Profile/Admin screenshots
were reviewed on desktop and mobile. This does not execute hosted RLS/SQL.
