# In-page mini-player

**Removed at user request:** the room no longer offers the floating-player toggle
or automatic floating. The description below documents the former behavior only.

The room automatically floats its existing official YouTube iframe when less
than 55% of the main stage is visible while scrolling inside the room.
The iframe is moved using CSS positioning, not recreated, copied or reparented.
The mini-player remains at least 200 by 200 pixels and its app controls are
outside the provider video rectangle, above the transport dock.

“กลับไปตัวเล่นหลัก” scrolls back; “ปิดตัวเล่นลอย” disables floating.
The main “ตัวเล่นลอย” toggle re-enables it. The preference lives only in the mounted
room, with no cookies, session credentials or storage tracking. It is disabled
while fullscreen, screen sharing, chat-only, disconnected or selecting a source.
Changing source sections within the persistent room layout retains the player;
leaving the room is unchanged and still tears playback down.

This does not float outside the browser or make a hidden tab visible.
Real visibility and browser/provider autoplay checks are unchanged. It does
not enable playback of a new video in a hidden tab. No PiP workaround or
background-player spoofing is used.
