# Official player continuity

## Separate video window on desktop

While YouTube is playing with sound in desktop Chrome, switching tabs or
minimizing the room requests a small same-site player window. A 350 ms delay
allows the OS to finish minimizing and cancels brief switches. The target is
the 200×200 CSS pixel minimum. The lower-right popup requests 201px height
because Windows Chrome rounds it down by a pixel. Native PiP requests 200×200.
Chrome controls the final size, position and browser frame. A popup can grow
temporarily to fit an audio or retry button below the video.
In a headed Windows Chrome check, the official iframe measured 200×200 at
the original volume, unmuted. A separate shell check measured a 200×232
viewport with the button and 200×200 again after removing it.

In **ข้อมูลและการใช้งาน**, uncheck **เปิดหน้าต่างเล็กอัตโนมัติเมื่อพับจอหรือสลับแท็บ**
to keep the player in the room. The preference is local to this browser.
The manual window button still works. The browser and YouTube decide if an
existing video continues in a background tab; the app does not start a new
song in a hidden player or provide audio-only playback.

A top-level same-origin navigation can carry audio permission from a recent
play click. To allow later switches in Chrome, use the icon beside the address
bar → **การตั้งค่าเว็บไซต์** → set **เสียง** and **ป๊อปอัปและการเปลี่ยนเส้นทาง**
to **อนุญาต**, then reload the room. These permissions belong to the browser.
In a fresh desktop Chrome test profile, pop-ups alone did not allow sound after
transient activation expired. With both settings enabled, the official player
started unmuted and advanced the queue without a further click.

If blocked, the existing player stays in place and the icon beside **ดูเต็มจอ**
is highlighted. Another switch without a fresh click won't repeat the prompt.
Click **ฟังต่อเมื่อพับจอ** to open the window directly. The popup persists across
tab returns, reusing the same iframe and audio permission. Close it or click
**ย้ายวิดีโอกลับมาที่ห้อง** to move back. Leaving the room or ending the queue
also closes it. A normal window can be covered by another application.

The browser's [automatic Picture-in-Picture action](https://developer.chrome.com/blog/automatic-picture-in-picture-media-playback)
still opens [Document Picture-in-Picture](https://developer.chrome.com/docs/web-platform/document-picture-in-picture)
when offered. Native automatic PiP returns to the room with the tab.
Embedded YouTube media does not generally qualify for that action.

Before moving an audible session, the new document checks
whether it may start media with sound. If a gesture is required, the existing
player stays in place and the small window offers **เล่นในหน้าต่างนี้**.
Returning without clicking closes an automatic prompt without reloading the
room iframe. The official widget may still request **เล่นพร้อมเสียง** after a move.
If the song ends while a solo host is deciding, accepting the prompt waits
for the server to confirm the queued successor before moving the player.

The separate window contains a same-origin `/player-window.html` shell, so
the official IFrame API has a real site origin and normal referrer. The shell
only signals readiness to its same-origin opener when visible. The room verifies
the sender's origin and window, then loads the API in the target document
before switching the single adapter to it. A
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
follows the actual playhead after the approved start. If both windows are
hidden at ENDED, a waiting song stays queued until a window returns or a
second member joins. If only the room is visible and the covered popup cannot
start the approved successor, playback returns to the room. The last song
still clears normally. Shared rooms follow the server clock; a hidden member
can rejoin at the current room position.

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
