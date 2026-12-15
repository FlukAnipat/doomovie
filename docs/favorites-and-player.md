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

Official YouTube controls are enabled for actual quality selection. “ขยายภาพ MV”
changes layout only, not source resolution, ownership or sync state. No deprecated
`setPlaybackQuality`, `vq`, artificial upscaling, stream extraction or proxy is used.
Resolution/fps availability depends on the video, YouTube/browser and network.
Reference: https://developers.google.com/youtube/iframe_api_reference

Local unit/browser tests use doubles and do not prove hosted SQL, official live
YouTube quality menus or device compatibility. Safari/iOS/Android/Firefox acceptance
remains necessary before claiming universal support.
