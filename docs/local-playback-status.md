# Local waiting versus room playback

**2026-12-16 update:** automatic recovery fading described below is disabled.
Visible recovery now preserves the exact existing volume/mute rather than
writing zero while awaiting PLAYING. See `stabilization-status.md`. Pending
automatic play requests are no longer periodically reissued by sync ticks.

## Waiting and gentle visible recovery

The browser tab title now shows `⏸ รอเล่น: …` while a playing room has a local
waiting source in a hidden tab. It restores its prior title on visible return or
cleanup. No Media Session claim, cookie or persistent preference is added.

New YouTube play requests must produce a real PLAYING snapshot before the sync
engine seeks forward to room time or reports success. Otherwise status remains
`starting`, with an explicit local start button if the provider needs a gesture.
This avoids advancing a still-silent cued video's clock merely because
`playVideo()` returned.

Visible local recovery fades audio over 400ms only after the provider's PLAYING
event. It never unmutes, never raises volume above the previously chosen target,
and cancels/restores on pause, a different source, provider error/autoplay block,
teardown or leaving visibility. A new volume/mute gesture overrides the fade.
No fade occurs during hidden-tab playback requests. Provider controls remain
unobstructed; only the adjacent status text changes.

The default is still synchronized room time, not an automatic individual rewind.
The existing explicit “เริ่มเพลงนี้ใหม่ทั้งห้อง” control remains the authorized
way to restart the room together.

The room's canonical playing state is shared; it does not prove that every
participant's browser has started playback. The player hook now exposes actual
local playing state from the adapter snapshot. Track details and the transport
dock distinguish local waiting from canonical playback.

New hidden-tab play attempts report `awaiting-visible` instead of ordinary sync
success. Before seeking a silent cued YouTube player to the room clock, the sync
engine checks whether play is permitted. If blocked, it leaves local position
alone; it does not retry provider playback, unmute, or change shared room state.
The usual visible recovery rejoins the server's current position.

“เริ่มเพลงนี้ใหม่ทั้งห้อง” is an explicit authorized room command, not an automatic
local reset. Viewers without control rights cannot see this action and the
server still verifies permissions and revision. Resetting one participant to
zero automatically would break synchronized viewing.

Queue completion remains based on provider ENDED events. No autonomous
`loadPlaylist`/`nextVideo` progression, worker-timer bypass or Media Session
privilege emulation is added. Hidden next-song playback is not enabled by this
change. Tests use local visibility/provider doubles, not proof of live browser
or provider background playback.
