import { afterEach, describe, expect, it, vi } from "vitest";
import { probeVideo } from "@/lib/source/probe";
import { sourceMessages } from "@/lib/source/messages";

class ProbeVideo extends EventTarget {
  duration = 120;
  error: MediaError | null = null;
  preload = "";
  muted = false;
  playsInline = false;
  src = "";
  pause = vi.fn();
  load = vi.fn();
  removeAttribute = vi.fn();
}
function setup() {
  const video = new ProbeVideo();
  const factory = vi.fn(() => video as unknown as HTMLVideoElement);
  const abort = new AbortController();
  return { video, factory, abort };
}
afterEach(() => vi.useRealTimers());
describe("client metadata probe with no HTML inspection", () => {
  it("accepts unknown media only after metadata and cleans up all temporary media", async () => {
    const h = setup();
    const result = probeVideo(
      "https://media.example/asset?id=123#mp4/480p?x=1",
      h.abort.signal,
      h.factory,
    );
    expect(h.video.src).toBe("https://media.example/asset?id=123");
    expect(h.video.preload).toBe("metadata");
    h.video.dispatchEvent(new Event("loadedmetadata"));
    await expect(result).resolves.toEqual({
      url: "https://media.example/asset?id=123",
      duration: 120,
    });
    expect(h.video.pause).toHaveBeenCalledOnce();
    expect(h.video.removeAttribute).toHaveBeenCalledWith("src");
    expect(h.video.load).toHaveBeenCalledTimes(2);
    h.video.dispatchEvent(new Event("error"));
    expect(h.video.pause).toHaveBeenCalledOnce();
  });
  it("returns webpage guidance on unknown-media metadata failure without fetching HTML", async () => {
    const h = setup();
    const result = probeVideo(
      "https://example.com/watch",
      h.abort.signal,
      h.factory,
    );
    h.video.dispatchEvent(new Event("error"));
    await expect(result).rejects.toThrow(sourceMessages.webpage);
  });
  it("reports upstream errors and codecs only when media events provide that distinction", async () => {
    const h = setup();
    const first = probeVideo(
      "https://example.com/film.mp4",
      h.abort.signal,
      h.factory,
    );
    h.video.dispatchEvent(new Event("error"));
    await expect(first).rejects.toThrow(sourceMessages.upstream);
    const second = probeVideo(
      "https://example.com/film.mp4",
      h.abort.signal,
      h.factory,
    );
    h.video.error = { code: 3 } as MediaError;
    h.video.dispatchEvent(new Event("error"));
    await expect(second).rejects.toThrow(sourceMessages.codec);
  });
  it("aborts on close/edit, times out at ten seconds, and does not accept late events", async () => {
    vi.useFakeTimers();
    const h = setup();
    const first = probeVideo(
      "https://example.com/film.mp4",
      h.abort.signal,
      h.factory,
    );
    const cancelled = expect(first).rejects.toMatchObject({
      name: "AbortError",
    });
    h.abort.abort();
    await cancelled;
    h.video.dispatchEvent(new Event("loadedmetadata"));
    expect(h.video.pause).toHaveBeenCalledOnce();
    const second = probeVideo(
      "https://example.com/unknown",
      new AbortController().signal,
      h.factory,
    );
    const timeout = expect(second).rejects.toThrow(sourceMessages.webpage);
    await vi.advanceTimersByTimeAsync(10_000);
    await timeout;
    expect(vi.getTimerCount()).toBe(0);
  });
  it("does not probe YouTube/HLS/Netflix/webpages/invalid hosts and exposes Infinity for live handling", async () => {
    const h = setup();
    for (const url of [
      "https://youtu.be/aqz-KE-bpKQ",
      "https://example.com/a.m3u8",
      "https://netflix.com/title/1",
      "https://example.com/watch.html",
      "https://localhost/a.mp4",
    ]) {
      await expect(
        probeVideo(url, h.abort.signal, h.factory),
      ).rejects.toThrow();
    }
    expect(h.factory).not.toHaveBeenCalled();
    h.video.duration = Infinity;
    const live = probeVideo(
      "https://example.com/a.mp4",
      h.abort.signal,
      h.factory,
    );
    h.video.dispatchEvent(new Event("loadedmetadata"));
    await expect(live).resolves.toEqual({
      url: "https://example.com/a.mp4",
      duration: Infinity,
    });
  });
});
