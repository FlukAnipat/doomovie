# Account favorites, requester presentation and native player controls

Apply 021 (account room identity), 022 (private favorites), then 023
(room-scoped profile presentation) after the existing 020 migration. These are
operator-reviewed SQL files; no hosted migration is automatically applied.

## Favorites

The heart on each YouTube result is a private app bookmark, not a YouTube Like.
It saves validated video ID/title/channel and optional metadata under `auth.uid()`.
There is no client-selectable owner, no public table access and no rewards for
bookmarking. Saves/removals are idempotent, serialized per account and capped at
200 items. A failed request never pretends the heart was saved. The favorites
view works without a Data API search request and queues through the existing
authorized FIFO admission, never immediately replacing current playback.

## Room profile presentation

023 returns only user IDs/display names/avatar paths/equipped style tokens for
current members and current/queued requesters, to authorized room members.
It does not return usernames, emails, reward balances or global profile lists.
Avatar Storage reads are extended only to authorized room peers/requesters;
signed URLs expire after 120 seconds. URLs already signed can remain usable
until expiry after room access is revoked. No arbitrary image URL is accepted.
Presentation refreshes periodically and after local profile saves. Historical
queue attribution is preserved as fallback when a profile is unavailable.

The song summary and FIFO queue show the display name, avatar, frame, name color
and name effect currently equipped. Missing images use a neutral fallback.
Chat uses the same room-scoped identity renderer. No client-provided CSS executes.

## Playback and picture quality

Native YouTube play/pause events that do not match an app-issued transition can
request a room command only when the viewer is authorized, connected, not loading,
not recovering and not suspended. The RPC independently rechecks control rights.
Viewer-only native toggles still reconcile locally without writes. ENDED events
continue to drive queue progression; app synchronization must never echo writes.
HTML5 picture clicks use the same authorized command. The old duplicate “tap”
button next to the title is removed; the dock provides accessible play/pause.

Official YouTube controls are enabled for actual quality selection. A single
“ดูเต็มจอ” button expands the player; it does not change source resolution,
ownership or sync state. The former MV layout toggle is removed. No deprecated
`setPlaybackQuality`, `vq`, artificial upscaling, stream extraction or proxy is used.
Resolution/fps availability depends on the video, YouTube/browser and network.
Reference: https://developers.google.com/youtube/iframe_api_reference

Local unit/browser tests use doubles and do not prove hosted SQL, official live
YouTube quality menus or device compatibility. Safari/iOS/Android/Firefox acceptance
remains necessary before claiming universal support.

## Opt-in random continuation (024)

Apply `20261215002400_room_random_music.sql` after 023. The owner can enable
**สุ่มเพลงต่อ**; it defaults off so the final queued song still clears the room
unless explicitly opted in. When source and queue are empty, the owner's open
browser fetches the existing official popular-video endpoint, shuffles candidates
and admits up to three via the ordinary FIFO RPC. No scraping or extra provider
integration is used. This needs configured YouTube search and an open connected
owner tab, not a background server DJ. A per-room 30-second claim prevents duplicate
batches across owner tabs; existing source/queue/screen sessions block claiming.
Search/admission failures remain visible and do not replace existing playback.

## Locks apply to all runtime users (025)

Apply `20261215002500_enforce_feature_locks.sql` after 024. Source and rewards
locks no longer have an admin testing exception. An administrator retains access
to management controls and can unlock a service, but cannot use locked room or
reward tools until then. Current playback is not forcibly replaced by a menu lock.
The member-facing UI fails closed while policies are unknown or unavailable,
removes direct-route forms and checks fresh protected access every five seconds
while visible. This supersedes earlier admin-testing exceptions in 015/016 docs.

## Independent service reads and verified unlocks (026)

Apply `20261215002600_consistent_source_access.sql` after 025. The member RPC
returns explicit known keys from the same source-access rows used by Admin.
The client accepts partial policy payloads from older installations: an absent
optional menu stays disabled without disabling an explicitly enabled YouTube menu.
Empty/non-boolean responses fail closed as read errors, with a retry action,
instead of falsely claiming the function is locked. Admin saves verify the
effective member-facing permission before displaying an opened/closed success
message; verification failure does not claim the saved write was rolled back.
