/** Progressive fallback for iPhone/iPad versions with native video fullscreen only. */
export type NativeFullscreenVideo = HTMLVideoElement & {
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
  webkitDisplayingFullscreen?: boolean;
};

export async function togglePlayerFullscreen(
  stage: HTMLElement,
  video: NativeFullscreenVideo | null,
  fallback?: () => void,
) {
  if (document.fullscreenElement === stage) {
    await document.exitFullscreen();
    return;
  }
  if (video?.webkitDisplayingFullscreen && video.webkitExitFullscreen) {
    video.webkitExitFullscreen();
    return;
  }
  if (stage.requestFullscreen && document.fullscreenEnabled !== false) {
    try {
      await stage.requestFullscreen();
      return;
    } catch {
      // Older mobile Safari may only allow the video element's native player.
    }
  }
  if (video?.webkitEnterFullscreen && !video.hidden) {
    try {
      video.webkitEnterFullscreen();
      return;
    } catch {
      // Live streams and not-yet-ready videos can reject native fullscreen.
    }
  }
  if (fallback) return fallback();
  throw new Error("เบราว์เซอร์นี้ไม่อนุญาตให้เปิดเต็มจอ ลองหมุนจอหรือเปิดใน Safari/Chrome");
}
