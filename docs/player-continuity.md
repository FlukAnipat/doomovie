# Official player continuity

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
