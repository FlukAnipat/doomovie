# Rename favorite categories

- Open **รายการโปรดของฉัน → แก้ไขชื่อหมวด**, or choose **แก้ไขชื่อหมวด**
  from the checkbox dropdown next to a song's heart.
- Select a category, enter its new name and save. Cancel does not save.
- Names remain 1–40 characters. Names differing only by case/outer spaces
  cannot collide with another category in the same account.
- IDs, favorite videos, category memberships, and the current category filter
  remain unchanged. No room queue writes or provider requests are involved.
- Server authorization only permits renaming the caller's own category.
  The expected old name prevents stale tabs from silently overwriting changes.

## Database requirement

Review/apply `supabase/migrations/20261216003300_rename_favorite_collection.sql`
after migration 032. Do not rerun the full setup bundle on an existing hosted DB.
Deploy the UI separately. Until the RPC is installed the app shows a safe setup
error and does not pretend the rename succeeded.

The pgTAP test is `supabase/tests/database/favorite_collection_rename.test.sql`.
Hosted SQL is not applied automatically.
