import { classify } from "./classify";
import { sourceMessages } from "./messages";

/** Browser-only metadata probe. Never fetches/parses HTML or sends a server request. */
export function probeVideo(
  input: string,
  signal: AbortSignal,
  makeVideo: () => HTMLVideoElement = () => document.createElement("video"),
): Promise<{ url: string; duration: number }> {
  const result = classify(input);
  if (result.kind === "invalid")
    return Promise.reject(new Error(result.reason));
  if (result.kind !== "html5" && result.kind !== "unknown_media")
    return Promise.reject(new Error(sourceMessages.webpage));
  if (signal.aborted)
    return Promise.reject(new DOMException("ยกเลิกการตรวจลิงก์", "AbortError"));
  return new Promise((resolve, reject) => {
    const video = makeVideo();
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      video.removeEventListener("loadedmetadata", ready);
      video.removeEventListener("error", failed);
      signal.removeEventListener("abort", abort);
      const duration = video.duration;
      video.pause();
      video.removeAttribute("src");
      video.load();
      if (error) reject(error);
      else resolve({ url: result.url, duration });
    };
    const ready = () => {
      if (!(video.duration > 0)) {
        finish(
          new Error(
            result.kind === "unknown_media"
              ? sourceMessages.webpage
              : sourceMessages.upstream,
          ),
        );
        return;
      }
      finish();
    };
    const failed = () =>
      finish(
        new Error(
          result.kind === "unknown_media"
            ? sourceMessages.webpage
            : video.error?.code === 3
              ? sourceMessages.codec
              : sourceMessages.upstream,
        ),
      );
    const abort = () =>
      finish(new DOMException("ยกเลิกการตรวจลิงก์", "AbortError"));
    const timer = setTimeout(
      () =>
        finish(
          new Error(
            result.kind === "unknown_media"
              ? sourceMessages.webpage
              : sourceMessages.upstream,
          ),
        ),
      10_000,
    );
    video.preload = "metadata";
    video.muted = true;
    video.playsInline = true;
    video.addEventListener("loadedmetadata", ready);
    video.addEventListener("error", failed);
    signal.addEventListener("abort", abort, { once: true });
    try {
      video.src = result.url;
      video.load();
    } catch {
      failed();
    }
  });
}
