# Admin member corrections

Install migrations 036 then 037 after 035, and deploy the UI separately.
Admin → สมาชิก → แก้ไขผู้เล่น supports display name, coins, cumulative XP,
level (converted to its starting XP), cumulative check-in count, genre and artist.
Normal user controls still cannot edit balances or XP.

The existing administrator-configured base/step reward curve remains authoritative.
No XP is earned from listening, viewing or app hours. Corrections do not fabricate
daily check-in claims or grant achievement rewards automatically.

Changes require a reason and confirmation. The server verifies administrator
role, validates all fields, locks relevant rows and compares the original values.
Concurrent reward claims or edits result in a stale-data error rather than lost
balances. Successful edits have before/after snapshots in private.member_edit_audit.
This private operator audit is separate from the user-facing reward ledger.

This is not unrestricted database access. Passwords/secrets, username/login,
account deletion/bans, usage/completion history, inventory grants and arbitrary
account fields are not editable here. Roles use the existing protected role dialog,
including self-role restrictions. Existing avatar/equipped presentation is unchanged.
Administrator self-wallet corrections are allowed and audited like any other target.
SQL tests require local Supabase/Docker; no hosted SQL is run automatically.
