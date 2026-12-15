# Local waiting versus room playback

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
