import { afterEach, describe, expect, it, vi } from "vitest";
import {
  togglePlayerFullscreen,
  type NativeFullscreenVideo,
} from "@/lib/player/fullscreen";
import { playbackTime } from "@/components/room/playback-controls";

afterEach(() => vi.unstubAllGlobals());
describe("progressive player fullscreen", () => {
  it("uses standard fullscreen and exits only the local stage", async () => {
    const requestFullscreen = vi.fn(async () => {});
    const exitFullscreen = vi.fn(async () => {});
    const stage = { requestFullscreen } as unknown as HTMLElement;
    vi.stubGlobal("document", {
      fullscreenEnabled: true,
      fullscreenElement: null,
      exitFullscreen,
    });
    await togglePlayerFullscreen(stage, null);
    expect(requestFullscreen).toHaveBeenCalledOnce();
    vi.stubGlobal("document", { fullscreenElement: stage, exitFullscreen });
    await togglePlayerFullscreen(stage, null);
    expect(exitFullscreen).toHaveBeenCalledOnce();
  });
  it("falls back to native iOS video fullscreen and supports exiting it", async () => {
    const enter = vi.fn();
    const exit = vi.fn();
    const stage = {} as HTMLElement;
    const video = {
      webkitEnterFullscreen: enter,
      webkitExitFullscreen: exit,
    } as unknown as NativeFullscreenVideo;
    vi.stubGlobal("document", {
      fullscreenEnabled: false,
      fullscreenElement: null,
    });
    await togglePlayerFullscreen(stage, video);
    expect(enter).toHaveBeenCalledOnce();
    video.webkitDisplayingFullscreen = true;
    await togglePlayerFullscreen(stage, video);
    expect(exit).toHaveBeenCalledOnce();
  });
  it("handles rejected standard requests with native fallback or a safe Thai message", async () => {
    const stage = {
      requestFullscreen: vi.fn(async () => {
        throw new Error("Permission denied");
      }),
    } as unknown as HTMLElement;
    vi.stubGlobal("document", {
      fullscreenEnabled: true,
      fullscreenElement: null,
    });
    const enter = vi.fn();
    await togglePlayerFullscreen(stage, {
      webkitEnterFullscreen: enter,
    } as unknown as NativeFullscreenVideo);
    expect(enter).toHaveBeenCalledOnce();
    await expect(togglePlayerFullscreen(stage, null)).rejects.toThrow(
      "เบราว์เซอร์นี้",
    );
  });
});
it("shows familiar movie timestamps including hours and invalid values", () => {
  expect(playbackTime(5.9)).toBe("0:05");
  expect(playbackTime(65)).toBe("1:05");
  expect(playbackTime(3723)).toBe("1:02:03");
  expect(playbackTime(NaN)).toBe("0:00");
  expect(playbackTime(-1)).toBe("0:00");
});
