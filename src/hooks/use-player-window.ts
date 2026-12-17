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
  activate?: () => void;
};
function windowApi() {
  return (window as Window & { documentPictureInPicture?: PlayerWindowApi })
    .documentPictureInPicture;
}
const subscribe = () => () => {};
const supported = () => typeof windowApi()?.requestWindow === "function";

export function playerWindowVisible() {
  return windowApi()?.window?.document.visibilityState === "visible";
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
// The empty first-party shell supplies our real origin; it has no session,
// room ID, playback URL or script of its own.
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
  const close = useCallback(() => session.current?.stop.abort(), []);
  useEffect(() => {
    window.addEventListener("pagehide", close);
    return () => {
      window.removeEventListener("pagehide", close);
      close();
    };
  }, [allowed, close, roomId]);

  const open = useCallback(
    async (automatic = false) => {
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
      if (automatic) {
        // A quick switch back can happen before the browser resolves requestWindow.
        document.addEventListener(
          "visibilitychange",
          () => {
            if (document.visibilityState === "visible") stop.abort();
          },
          { signal },
        );
      }
      signal.addEventListener(
        "abort",
        () => {
          session.current = null;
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
        // Leave room for a 200px-tall player even when an audio gesture is needed.
        view = await api.requestWindow({
          width: 200,
          height: 232,
          preferInitialWindowPlacement: true,
        });
        if (signal.aborted) return view.close();
        const end = () => stop.abort();
        view.addEventListener("pagehide", end, { once: true, signal });
        const doc = await loadShell(view, signal);
        if (signal.aborted) return;
        doc.defaultView?.addEventListener("pagehide", end, {
          once: true,
          signal,
        });
        const host = doc.getElementById("player");
        const footer = doc.getElementById("controls");
        if (!host || !footer) throw new Error("ไม่มีตัวเล่น");
        // Keep the room playing while the other window loads the official API.
        await loadYouTubeApi(doc);
        const needsGesture = automatic && (await needsAudioGesture(doc));
        if (signal.aborted) return;
        if (view.closed || !doc.defaultView) return end();
        const attach = () => {
          if (signal.aborted || attached || !host.isConnected) return;
          attached = true;
          setHost(host);
          setSurface({ controls: footer });
        };
        request.pending = false;
        // Do not tear down audible playback for a window that cannot start it.
        if (needsGesture) setSurface({ controls: footer, activate: attach });
        else attach();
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
    [allowed, setHost],
  );

  useEffect(() => {
    if (!available || !allowed || !playingWithSound || surface) return;
    const media = navigator.mediaSession;
    const enter = (details: PiPAction) => {
      const reason = details.enterPictureInPictureReason ?? details.reason;
      void open(reason === "contentoccluded" || document.hidden);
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
    // Embedded media does not always qualify for browser-initiated PiP.
    // A recent real click can still provide transient activation on tab hide.
    const onHide = (event: Event) => {
      if (
        event.isTrusted &&
        document.hidden &&
        navigator.userActivation?.isActive
      )
        void open(true);
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      if (registered) media.setActionHandler(enterPiP, null);
      const pending = session.current;
      if (pending?.automatic && pending.pending) pending.stop.abort();
    };
  }, [available, allowed, playingWithSound, surface, open]);
  return { available, surface, opening, error, open, close };
}
