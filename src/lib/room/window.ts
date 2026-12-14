import { roomCodeSchema } from "./contracts";

export type RoomWindow = {
  navigate: (code: string) => boolean;
  cancel: () => void;
};

/** Call synchronously from the existing join/create gesture, before any await.
 * This is a visible, ordinary room window, not a background playback mode.
 */
export function reserveRoomWindow(): RoomWindow | null {
  if (window.matchMedia("(max-width: 767px), (pointer: coarse)").matches)
    return null;
  let popup: Window | null = null;
  const cancel = () => {
    try {
      if (popup && !popup.closed) popup.close();
    } catch {
      // A browser-managed/closed window must not break the lobby.
    }
  };
  try {
    const width = Math.min(720, Math.floor(window.screen.availWidth / 2));
    const height = Math.min(900, window.screen.availHeight);
    popup = window.open(
      "about:blank",
      "_blank",
      `popup=yes,width=${width},height=${height},left=${Math.max(0, window.screen.availWidth - width)},top=0`,
    );
    if (!popup) return null;
    // `noopener` in window.open returns null even on success, making a blocked
    // popup indistinguishable. Sever the opener immediately instead.
    popup.opener = null;
    popup.document.title = "กำลังเตรียมห้อง · doomovie";
    popup.document.body.textContent = "กำลังเตรียมห้อง กรุณารอสักครู่…";
    return {
      cancel,
      navigate(code) {
        const parsed = roomCodeSchema.safeParse(code);
        if (!parsed.success) {
          cancel();
          return false;
        }
        try {
          if (!popup || popup.closed) return false;
          popup.location.replace(`/room/${parsed.data}`);
        } catch {
          cancel();
          return false;
        }
        try {
          popup.focus();
        } catch {
          // Focus is optional; a successful navigation must not open twice.
        }
        return true;
      },
    };
  } catch {
    cancel();
    return null;
  }
}
