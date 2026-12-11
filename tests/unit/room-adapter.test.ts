import { describe, expect, it, vi } from "vitest";
import { RoomAdapter } from "@/lib/player/room-adapter";
import type { Html5Adapter } from "@/lib/player/html5-adapter";
import type { YouTubeAdapter } from "@/lib/player/youtube-adapter";
function adapter(provider: "html5" | "youtube") {
  return {
    provider,
    capabilities: {
      play: true,
      pause: true,
      seek: true,
      playbackRate: provider === "html5",
    },
    snapshot: vi.fn(() => ({
      ready: true,
      playing: false,
      position: 0,
      duration: 120,
      playbackRate: 1,
    })),
    load: vi.fn(async () => {}),
    unload: vi.fn(async () => {}),
    play: vi.fn(async () => {}),
    pause: vi.fn(async () => {}),
    seek: vi.fn(async () => {}),
    setPlaybackRate: vi.fn(async () => {}),
    dispose: vi.fn(),
  };
}
describe("one active room adapter", () => {
  it("unloads before switching and delegates to provider capabilities without loading inactive media", async () => {
    const html5 = adapter("html5");
    const youtube = adapter("youtube");
    const room = new RoomAdapter(
      html5 as unknown as Html5Adapter,
      youtube as unknown as YouTubeAdapter,
    );
    const action = {
      token: 1,
      signal: new AbortController().signal,
      isCurrent: () => true,
    };
    expect(room.supports("external")).toBe(false);
    await room.load(
      { provider: "html5", ref: "https://media.example/file.mp4" },
      action,
    );
    expect(youtube.load).not.toHaveBeenCalled();
    await room.load({ provider: "youtube", ref: "abcdefghijk" }, action);
    expect(html5.unload).toHaveBeenCalledOnce();
    expect(room.capabilities.playbackRate).toBe(false);
    await room.play(action);
    expect(youtube.play).toHaveBeenCalledOnce();
    await room.unload(action);
    expect(youtube.unload).toHaveBeenCalledOnce();
    expect(room.snapshot().ready).toBe(false);
    room.dispose();
    expect(html5.dispose).toHaveBeenCalledOnce();
    expect(youtube.dispose).toHaveBeenCalledOnce();
  });
  it("does not discard the active adapter on an obsolete unload action", async () => {
    const html5 = adapter("html5");
    const youtube = adapter("youtube");
    const room = new RoomAdapter(
      html5 as unknown as Html5Adapter,
      youtube as unknown as YouTubeAdapter,
    );
    const action = {
      token: 1,
      signal: new AbortController().signal,
      isCurrent: () => true,
    };
    await room.load({ provider: "youtube", ref: "abcdefghijk" }, action);
    await expect(
      room.unload({ ...action, isCurrent: () => false }),
    ).rejects.toMatchObject({ name: "AbortError" });
    await room.pause(action);
    expect(youtube.pause).toHaveBeenCalledOnce();
    room.dispose();
  });
});
