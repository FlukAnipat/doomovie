# Official player continuity

## Separate video window on desktop

With YouTube active, click **ฟังต่อเมื่อพับจอ** below the player on
a browser offering [Document Picture-in-Picture](https://developer.chrome.com/docs/web-platform/document-picture-in-picture).
Leave the small video window visible when changing tabs or minimizing the
main window. If prompted, click **เล่นพร้อมเสียง** inside the new window.
Closing it returns playback to the room. The choice is local to this visit.
No SQL or browser setting changes are needed.

The separate window contains a same-origin `/player-window.html` shell, so
the official IFrame API has a real site origin and normal referrer. Opening
that static file directly has no room, script or playback. The room loads the
API in the target document before switching the single adapter to it. A
handoff creates a fresh iframe and may briefly buffer; subsequent queue items
reuse it. Only the original room owns membership, transport, the server clock
and the host's revision-checked ENDED transaction.

Visibility and clipping are checked in the document displaying the video.
Below the 200×200 player minimum, expand the window to resume. The detached
player waits for a local gesture on autoplay rejection instead of retrying
muted. A closed or unavailable window, screen lock, ads or provider/network
delays can interrupt playback. This is not audio-only or gapless playback.

Manual check: start two embeddable videos in a local room, move the player
mid-song, switch tabs and minimize the main window through the natural end.
Verify a single queue advance and PLAYING with the previous volume/mute on
the next video. Return to the room and close the small window; check that
the room revision has not changed. This passed with the official YouTube
player on desktop Chrome and Edge and local Auth/room/queue doubles: the room document
was hidden and the video document visible. The check observes player events,
not speaker output. Headless Playwright uses a second document and provider
doubles for failure, resize, guest, consent and queue cleanup checks.

## In-room playback

After ENDED, a server-confirmed successor can start directly using
`loadVideoById` on the same visible iframe. Other transitions cue first.
An initial in-room autoplay block can use a muted fallback. After the player
has played with sound, a subsequent block instead prompts for local playback.
An existing video is not paused just because the room tab becomes hidden.

When the database roster contains only the host, local drift correction
follows the actual playhead after the approved start. If that player document
is hidden at ENDED, a waiting song stays queued until the player returns or a
second member joins. The last song still clears normally. Shared rooms follow
the server clock; a hidden member can rejoin at the current room position.

A visible, playing embed reporting YouTube HTML5 error 5 can retry from the last
observed position in its existing iframe. Limit retries to three per load and
require at least eight seconds of progress between them. A failed hidden embed
can recover on return if the approved revision still matches. A persistent
failure offers **ลองเล่นต่อ** in the small window. None of these recoveries
advances the queue or sends a playback command. Errors such as embedding
denials do not qualify for automatic retry.

Tests with local API doubles cover retained iframe/audio, cancellation and
blocked hidden starts. In a headed Chrome run an actual error 5 recovered
at about 42 seconds but recurred near 60 seconds. The same error reproduced
with the official API alone in a visible document. A retry cannot guarantee
that the browser and provider will be able to play the rest of a video.
