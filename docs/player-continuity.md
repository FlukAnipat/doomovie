# Official player continuity

## Separate video window on desktop

With YouTube active, open **ข้อมูลและการใช้งาน → เล่นในหน้าต่างแยก** on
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
player on desktop Edge and local Auth/room/queue doubles: the room document
was hidden and the video document visible. The check observes player events,
not speaker output. Headless Playwright uses a second document and provider
doubles for failure, resize, guest, consent and queue cleanup checks.

## In-room playback

YouTube-to-YouTube transitions now cue the next video on the existing ready,
healthy official iframe instead of destroying it. This preserves local volume,
mute settings and iframe/fullscreen identity without fetching media or using
undocumented endpoints. A cue is awaited with cancellation, timeout and provider
error handling. Failed/unready players still use normal reconstruction.

This improves foreground continuity; it does **not** enable hidden-tab playback.
The existing real-visibility gate for new play requests remains in place, as do
autoplay restrictions and the visible-only muted fallback. A currently playing
video is not paused solely because a tab becomes hidden. A next video cued while
hidden waits for the player to become visible before the normal sync loop plays
it. No visibility values are spoofed, permission checks removed, or automatic
unmute added.

Tests use local API doubles, verify retained iframe/audio and cancellation, and
explicitly verify that a new hidden play request remains blocked. They do not
establish live YouTube or cross-device background playback support.
