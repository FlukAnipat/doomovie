# Account identity in real rooms (021)

Apply `20261215002100_account_room_identity.sql` after 020. The agent does not
automatically apply hosted migrations.

The old real-room entry prioritized the device-wide `doomovie.nickname` value,
which could retain `test` or another account's nickname after switching logins.
Real rooms now resolve the protected current profile name, falling back only to
the current account name on a temporary profile lookup failure. Demo nickname
storage is no longer read or written by real-room entry. RoomEntry is keyed by
account ID as well as room code, so switching users tears down the old room.

The database is the final authority: every member insert/update uses that user's
account display name (or username). RPC nickname arguments remain compatible with
older clients but cannot replace this canonical name. The member column supports
the full forty-character profile name. Existing active memberships are backfilled;
profile edits synchronize active memberships. Client profile-save events refresh
the current room roster without replacing the player or reconnecting chat.
Chat names resolve from that protected roster. Historical queue attribution is
unchanged, preserving the name at the time an item was added.

Avatar/cosmetic sharing is not introduced; private avatar access remains private.
SQL security tests are provided but require a local/disposable running Supabase.
