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
  requestWindow(options: { width: number; height: number }): Promise<Window>;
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
  setHost: (host: HTMLElement | null) => void,
) {
  const available = useSyncExternalStore(subscribe, supported, () => false);
  const session = useRef<AbortController | null>(null);
  const [controls, setControls] = useState<HTMLElement | null>(null);
  const [opening, setOpening] = useState(false);
  const [error, setError] = useState("");
  const close = useCallback(() => session.current?.abort(), []);
  useEffect(() => {
    window.addEventListener("pagehide", close);
    return () => {
      window.removeEventListener("pagehide", close);
      close();
    };
  }, [allowed, close, roomId]);

  async function open() {
    const api = windowApi();
    if (!allowed || !api || session.current) return;
    const stop = new AbortController();
    session.current = stop;
    const { signal } = stop;
    let view: Window | undefined;
    signal.addEventListener(
      "abort",
      () => {
        session.current = null;
        setControls(null);
        setOpening(false);
        setHost(null);
        if (view && !view.closed) view.close();
      },
      { once: true },
    );
    setOpening(true);
    setError("");
    try {
      view = await api.requestWindow({ width: 512, height: 332 });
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
      if (signal.aborted) return;
      if (view.closed || !doc.defaultView) return end();
      setHost(host);
      setControls(footer);
      setOpening(false);
    } catch {
      if (signal.aborted) return;
      stop.abort();
      setError("เปิดหน้าต่างแยกไม่ได้ ลองเปิดอีกครั้งใน Chrome หรือ Edge บนคอมพิวเตอร์");
    }
  }
  return { available, controls, opening, error, open, close };
}
