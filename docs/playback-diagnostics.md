# Local opt-in playback diagnostics

Open room player **ข้อมูลและการใช้งาน → ตรวจปัญหาเสียง**. Start recording before
reproducing the problem, use the browser normally until the track changes, then
return and stop recording. Copy the report if you choose to share it.

This adds no playback privileges and does not fix hidden-tab playback by itself.
The recorder observes the actual document visibility and official player callbacks,
and distinguishes the app's hidden/offscreen guards from provider
`onAutoplayBlocked`, provider errors and actual PLAYING/PAUSED/CUED/ENDED states.
Audio volume/mute, local sync status and successful completion transactions
are recorded. Reused iframe cue requests are identified.

Nothing is sent automatically or kept in cookies/localStorage. Only the most recent
200 non-identical consecutive events are kept in memory; leaving the player clears
them. The payload includes no room/video/account IDs, titles, URLs, chat, credentials,
arbitrary exception messages or browser fingerprint. The user's browser may throttle
callbacks; timestamps document observation times, not guaranteed server event times.

Interpretation:

- `visibility` is the room tab's state. On `provider-state`, `separateWindow`
  identifies the optional video window and `playerVisible` reflects the
  visibility and clipping of the actual player in its own document.
- `app-play-blocked` with `reason: tab-hidden`: the app stopped the request before
  calling the provider. This is **not evidence of Chrome autoplay rejection**.
- `provider-autoplay-blocked`: the official widget reported an autoplay block.
- `provider-state` `state: 1`, `muted: true` or `volume: 0`: provider is playing
  but local audio is muted/zero; this is not a failed cue.
- `provider-error`: the provider returned an error code; `position` is the
  last observed playing position for that load.
- `provider-retry`: the visible player requested local recovery after error 5.
  A subsequent `provider-state` with `state: 1` confirms playback resumed.

Playwright normally emulates tab focus. For a real-device test, check the
reported visibility values rather than assuming a minimized window means a
hidden document. See [player continuity](player-continuity.md) for the
separate-window test and its limits.
