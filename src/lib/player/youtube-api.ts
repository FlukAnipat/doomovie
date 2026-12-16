export interface YouTubePlayer {
  loadVideoById?: (options: { videoId: string; startSeconds: number }) => void;
  cueVideoById: (options: { videoId: string; startSeconds?: number }) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  getPlayerState: () => number;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlaybackRate: () => number;
  getIframe: () => HTMLIFrameElement;
  setVolume?: (volume: number) => void;
  getVolume?: () => number;
  mute?: () => void;
  unMute?: () => void;
  isMuted?: () => boolean;
  destroy: () => void;
}
export type YouTubeOptions = {
  width: string;
  height: string;
  videoId?: string;
  playerVars: {
    playsinline: number;
    controls: number;
    disablekb: number;
    autoplay: number;
    origin: string;
  };
  events: {
    onReady: (event: { target: YouTubePlayer }) => void;
    onStateChange: (event: { data: number; target: YouTubePlayer }) => void;
    onError: (event: { data: number }) => void;
    onAutoplayBlocked: () => void;
  };
};
export interface YouTubeApi {
  Player: new (element: HTMLElement, options: YouTubeOptions) => YouTubePlayer;
}
declare global {
  interface Window {
    YT?: YouTubeApi;
    onYouTubeIframeAPIReady?: () => void;
  }
}
// Each embed must receive the provider's messages in its own window.
const pending = new WeakMap<Document, Promise<YouTubeApi>>();

/** Shared lazy script; caller cancellation must not abort other players' loader. */
export function loadYouTubeApi(doc: Document = document): Promise<YouTubeApi> {
  const view = doc.defaultView ?? window;
  if (view.YT?.Player) return Promise.resolve(view.YT);
  const existing = pending.get(doc);
  if (existing) return existing;
  const loading = new Promise<YouTubeApi>((resolve, reject) => {
    const previous = view.onYouTubeIframeAPIReady;
    const script = doc.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.referrerPolicy = "strict-origin-when-cross-origin";
    script.dataset.doomovieYoutube = "true";
    const cleanup = () => {
      clearTimeout(timer);
      script.removeEventListener("error", failed);
      view.removeEventListener?.("pagehide", failed);
      if (view.onYouTubeIframeAPIReady === ready) {
        if (previous) view.onYouTubeIframeAPIReady = previous;
        else delete view.onYouTubeIframeAPIReady;
      }
    };
    const failed = () => {
      cleanup();
      script.remove();
      reject(
        new Error("โหลด YouTube ไม่สำเร็จ ตรวจสอบการเชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่"),
      );
    };
    const ready = () => {
      cleanup();
      try {
        previous?.();
      } catch {
        /* An unrelated callback must not break this loader. */
      }
      if (view.YT?.Player) resolve(view.YT);
      else failed();
    };
    const timer = setTimeout(failed, 15_000);
    view.onYouTubeIframeAPIReady = ready;
    view.addEventListener?.("pagehide", failed, { once: true });
    script.addEventListener("error", failed, { once: true });
    doc.head.appendChild(script);
  }).catch((error: unknown) => {
    pending.delete(doc);
    throw error;
  });
  pending.set(doc, loading);
  return loading;
}
export function youtubeError(code: number): string {
  switch (code) {
    case 101:
    case 150:
      return "เจ้าของวิดีโอไม่อนุญาตให้ฝัง ลองวิดีโออื่น";
    case 100:
      return "วิดีโอถูกลบหรือเป็นส่วนตัว เลือกวิดีโอ YouTube ที่เปิดให้รับชมและฝังได้";
    case 153:
      return "YouTube ไม่ได้รับข้อมูลเว็บไซต์ต้นทาง ตรวจสอบ Referrer-Policy หรือตัวบล็อกความเป็นส่วนตัว";
    case 2:
      return "รหัสวิดีโอ YouTube ไม่ถูกต้อง วางลิงก์วิดีโอใหม่";
    case 5:
      return "เบราว์เซอร์เล่น YouTube นี้ไม่ได้ ลองเบราว์เซอร์อื่นหรือใช้โหมดแชท";
    default:
      return "เปิด YouTube ไม่สำเร็จ ตรวจสอบเครือข่ายหรือเลือกวิดีโออื่น";
  }
}
