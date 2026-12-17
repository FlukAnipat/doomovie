"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { loadYouTubeApi } from "@/lib/player/youtube-api";

type PlayerWindowApi = {
  readonly window?: Window | null;
  requestWindow(options: {
    width: number;
    height: number;
    preferInitialWindowPlacement: boolean;
  }): Promise<Window>;
};
// Chromium supports this action ahead of TypeScript's DOM declarations.
const enterPiP = "enterpictureinpicture" as MediaSessionAction;
type PiPAction = MediaSessionActionDetails & {
  enterPictureInPictureReason?: string;
  reason?: string;
};
type PlayerSurface = {
  controls: HTMLElement;
  automatic: boolean;
  activate?: () => void;
};
function windowApi() {
  return (window as Window & { documentPictureInPicture?: PlayerWindowApi })
    .documentPictureInPicture;
}
const subscribe = () => () => {};
const supported = () => typeof windowApi()?.requestWindow === "function";
const autoWindowKey = "doomovie.autoPlayerWindow";
function readAutoWindow() {
  try {
    return (
      typeof window === "undefined" ||
      localStorage.getItem(autoWindowKey) !== "off"
    );
  } catch {
    return true;
  }
}

let popupPlayer: Document | null = null;
export function playerWindowVisible() {
  return (
    windowApi()?.window?.document.visibilityState === "visible" ||
    popupPlayer?.visibilityState === "visible"
  );
}

// A same-site top-level navigation can carry Chrome's audio permission from
// the real play click. A new about:blank Document PiP often cannot.
function openPopup() {
  // Leave room for Chrome's own frame at the lower-right edge. Windows
  // Chrome rounds the requested inner height down by one CSS pixel.
  const left = Math.max(0, screen.availWidth - 224);
  const top = Math.max(0, screen.availHeight - 284);
  return window.open(
    "/player-window.html",
    "_blank",
    `popup,width=200,height=201,left=${left},top=${top}`,
  );
}

function popupDocument(view: Window, signal: AbortSignal) {
  return new Promise<Document>((resolve, reject) => {
    const timer = setTimeout(fail, 12_000);
    function cleanup() {
      clearTimeout(timer);
      window.removeEventListener("message", ready);
      signal.removeEventListener("abort", fail);
    }
    function fail() {
      cleanup();
      reject(new Error("เปิดหน้าต่างวิดีโอไม่สำเร็จ"));
    }
    function ready(event: MessageEvent) {
      if (
        event.source !== view ||
        event.origin !== location.origin ||
        event.data !== "doomovie:player-ready"
      )
        return;
      cleanup();
      try {
        resolve(view.document);
      } catch {
        fail();
      }
    }
    window.addEventListener("message", ready);
    signal.addEventListener("abort", fail, { once: true });
  });
}

async function needsAudioGesture(doc: Document) {
  const browser = doc.defaultView?.navigator as
    | (Navigator & { getAutoplayPolicy?: (type: "mediaelement") => string })
    | undefined;
  const policy = browser?.getAutoplayPolicy?.("mediaelement");
  if (policy) return policy !== "allowed";
  // A new PiP document can have different autoplay permissions from the room.
  // Chromium rejects play() immediately when gated. Cancel an allowed request
  // with load() before supplying any source: no media, download or audio output.
  const probe = doc.createElement("audio");
  const attempt = probe.play();
  probe.load();
  return attempt.then(
    () => false,
    (error: DOMException) => error.name === "NotAllowedError",
  );
}

// A blank PiP document has no site URL for YouTube's required referrer.
// The first-party shell supplies our real origin; it has no session, room ID
// or playback URL.
function loadShell(view: Window, signal: AbortSignal) {
  const doc = view.document;
  doc.title = "doomovie · YouTube";
  doc.documentElement.lang = "th";
  doc.body.style.cssText = "margin:0;background:#091521;overflow:hidden";
  const frame = doc.createElement("iframe");
  frame.title = "ตัวเล่น doomovie";
  frame.allow = "autoplay; fullscreen";
  frame.referrerPolicy = "strict-origin-when-cross-origin";
  frame.style.cssText = "display:block;width:100vw;height:100vh;border:0";
  frame.src = new URL("/player-window.html", window.location.origin).href;
  return new Promise<Document>((resolve, reject) => {
    const timer = setTimeout(fail, 12_000);
    function cleanup() {
      clearTimeout(timer);
      signal.removeEventListener("abort", fail);
      frame.onload = frame.onerror = null;
    }
    function fail() {
      cleanup();
      reject(new Error("เปิดหน้าต่างวิดีโอไม่สำเร็จ"));
    }
    frame.onload = () => {
      const content = frame.contentDocument;
      if (!content?.getElementById("player")) return fail();
      cleanup();
      resolve(content);
    };
    frame.onerror = fail;
    signal.addEventListener("abort", fail, { once: true });
    doc.body.appendChild(frame);
  });
}

export function usePlayerWindow(
  roomId: string,
  allowed: boolean,
  playingWithSound: boolean,
  setHost: (host: HTMLElement | null) => void,
) {
  const available = useSyncExternalStore(subscribe, supported, () => false);
  const session = useRef<{
    stop: AbortController;
    automatic: boolean;
    pending: boolean;
  } | null>(null);
  const [surface, setSurface] = useState<PlayerSurface | null>(null);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const [blocked, setBlocked] = useState(false);
  const [autoOpen, setAutoOpen] = useState(readAutoWindow);
  const close = useCallback(() => session.current?.stop.abort(), []);
  function changeAutoOpen(enabled: boolean) {
    setAutoOpen(enabled);
    setBlocked(false);
    if (!enabled && session.current?.automatic) close();
    try {
      localStorage.setItem(autoWindowKey, enabled ? "on" : "off");
    } catch {
      // The current room still honors the choice without persistent storage.
    }
  }
  useEffect(() => {
    window.addEventListener("pagehide", close);
    return () => {
      window.removeEventListener("pagehide", close);
      close();
    };
  }, [allowed, close, roomId]);

  const open = useCallback(
    async (automatic = false, nativePiP = false) => {
      const api = windowApi();
      if (
        !allowed ||
        !api ||
        session.current ||
        api.window ||
        document.pictureInPictureElement
      )
        return;
      const stop = new AbortController();
      const request = { stop, automatic, pending: true };
      session.current = request;
      const { signal } = stop;
      let view: Window | undefined;
      let attached = false;
      let popup: Window | null = null;
      if (automatic) {
        // A quick switch back can happen before the browser resolves requestWindow.
        document.addEventListener(
          "visibilitychange",
          () => {
            // Keep the same authorized popup across future switches. Native
            // automatic PiP follows the browser's return-to-tab lifecycle.
            if (document.visibilityState === "visible" && (!attached || !popup))
              stop.abort();
          },
          { signal },
        );
      }
      signal.addEventListener(
        "abort",
        () => {
          session.current = null;
          if (popup) popupPlayer = null;
          setSurface(null);
          setOpening(false);
          if (attached) setHost(null);
          if (view && !view.closed) view.close();
        },
        { once: true },
      );
      setOpening(true);
      setError("");
      try {
        const end = () => stop.abort();
        let doc: Document;
        popup = nativePiP ? null : openPopup();
        if (popup) {
          view = popup;
          doc = await popupDocument(view, signal);
        } else {
          if (automatic && !nativePiP) {
            setBlocked(true);
            return end();
          }
          view = await api.requestWindow({
            width: 200,
            height: 200,
            preferInitialWindowPlacement: true,
          });
          if (signal.aborted) return view.close();
          view.addEventListener("pagehide", end, { once: true, signal });
          doc = await loadShell(view, signal);
        }
        if (signal.aborted) return;
        if (popup) popupPlayer = doc;
        doc.defaultView?.addEventListener("pagehide", end, {
          once: true,
          signal,
        });
        const host = doc.getElementById("player");
        const footer = doc.getElementById("controls");
        if (!host || !footer) throw new Error("ไม่มีตัวเล่น");
        // Keep the room playing while the other window loads the official API.
        await loadYouTubeApi(doc);
        if (signal.aborted) return;
        const needsGesture = playingWithSound && (await needsAudioGesture(doc));
        if (signal.aborted) return;
        if (
          view.closed ||
          !doc.defaultView ||
          doc.visibilityState !== "visible"
        )
          return end();
        const bounds = host.getBoundingClientRect();
        if (bounds.width < 200 || bounds.height < 200) return end();
        const attach = () => {
          if (signal.aborted || attached || !host.isConnected) return;
          if (doc.visibilityState !== "visible") return end();
          attached = true;
          setBlocked(false);
          setHost(host);
          setSurface({ controls: footer, automatic });
        };
        request.pending = false;
        // Do not tear down audible playback for a window that cannot start it.
        if (needsGesture) {
          setBlocked(true);
          setSurface({ controls: footer, automatic, activate: attach });
        } else attach();
        setOpening(false);
      } catch {
        if (signal.aborted) return;
        stop.abort();
        if (!automatic)
          setError(
            "เปิดหน้าต่างแยกไม่ได้ ลองเปิดอีกครั้งใน Chrome หรือ Edge บนคอมพิวเตอร์",
          );
      }
    },
    [allowed, playingWithSound, setHost],
  );

  useEffect(() => {
    if (!autoOpen || !available || !allowed || !playingWithSound || surface)
      return;
    const media = navigator.mediaSession;
    const enter = (details: PiPAction) => {
      const reason = details.enterPictureInPictureReason ?? details.reason;
      void open(reason === "contentoccluded" || document.hidden, true);
    };
    let registered = false;
    try {
      if (media) {
        media.setActionHandler(enterPiP, enter);
        registered = true;
      }
    } catch {
      // Document PiP may be available without the Media Session action.
    }
    // An embedded YouTube player rarely receives a native Auto PiP action.
    // A site popup permission can also allow a later switch after activation
    // expires. Respect a denial and leave the existing iframe playing.
    let leaving = false;
    let pendingOpen: ReturnType<typeof setTimeout> | undefined;
    const leave = () => {
      leaving = true;
      clearTimeout(pendingOpen);
    };
    const restore = () => {
      leaving = false;
    };
    const onHide = (event: Event) => {
      clearTimeout(pendingOpen);
      if (!event.isTrusted || !document.hidden || leaving) return;
      // A dismissed prompt or a denied popup should not appear on every
      // switch. A new click can grant a fresh opportunity to open with sound.
      if (blocked && !navigator.userActivation?.isActive) return;
      // Let the OS finish minimizing the opener before creating its child,
      // otherwise Windows can bury both windows in the same transition.
      pendingOpen = setTimeout(() => {
        if (document.hidden && !leaving) void open(true);
      }, 350);
    };
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", restore);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      clearTimeout(pendingOpen);
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", restore);
      document.removeEventListener("visibilitychange", onHide);
      if (registered) media.setActionHandler(enterPiP, null);
      const pending = session.current;
      if (pending?.automatic && pending.pending) pending.stop.abort();
    };
  }, [autoOpen, available, allowed, playingWithSound, surface, open, blocked]);
  return {
    available,
    surface,
    opening,
    error,
    blocked,
    open,
    close,
    autoOpen,
    changeAutoOpen,
  };
}
