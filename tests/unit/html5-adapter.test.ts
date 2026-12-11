import { afterEach, describe, expect, it, vi } from "vitest";
import { Html5Adapter, mediaErrorMessage } from "@/lib/player/html5-adapter";
import { directVideoUrl, resolveHtml5Source } from "@/lib/player/html5-source";
import type { PlayerAction } from "@/lib/player/types";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";

class FakeVideo extends EventTarget {
  src = "";
  currentTime = 0;
  duration = 60;
  readyState = 0;
  paused = true;
  ended = false;
  playbackRate = 1;
  error: MediaError | null = null;
  canPlayType = vi.fn(() => "probably" as CanPlayTypeResult);
  play = vi.fn(async () => {
    this.paused = false;
  });
  pause = vi.fn(() => {
    this.paused = true;
  });
  load = vi.fn(() => {});
  removeAttribute = vi.fn((name: string) => {
    if (name === "src") {
      this.src = "";
      this.readyState = 0;
    }
  });
}
function setup() {
  const fake = new FakeVideo();
  // Narrow DOM test double: the adapter uses only these media fields/events.
  const video = fake as unknown as HTMLVideoElement;
  const controller = new AbortController();
  const action: PlayerAction = {
    token: 1,
    signal: controller.signal,
    isCurrent: () => !controller.signal.aborted,
  };
  const resolve = vi.fn(async () => ({
    url: "https://media.example/film.mp4",
    mime: "video/mp4" as const,
  }));
  const adapter = new Html5Adapter(video, resolve);
  return { fake, adapter, action, controller, resolve };
}
afterEach(() => vi.useRealTimers());
describe("HTML5 adapter lifecycle", () => {
  it("waits for playable media, then performs guarded play/pause/seek/rate", async () => {
    const h = setup();
    const load = h.adapter.load(
      { provider: "html5", ref: "https://media.example/film.mp4" },
      h.action,
    );
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    h.fake.readyState = 3;
    h.fake.dispatchEvent(new Event("canplay"));
    await load;
    expect(h.fake.src).toContain("film.mp4");
    await h.adapter.play(h.action);
    expect(h.adapter.snapshot().playing).toBe(true);
    await h.adapter.seek(100, h.action);
    expect(h.fake.currentTime).toBe(60);
    await h.adapter.setPlaybackRate(1.03, h.action);
    await h.adapter.pause(h.action);
    expect(h.adapter.snapshot().playing).toBe(false);
    h.adapter.dispose();
    expect(h.fake.src).toBe("");
  });
  it("cancels readiness waits and never applies stale work", async () => {
    const h = setup();
    const load = h.adapter.load(
      { provider: "html5", ref: "https://media.example/film.mp4" },
      h.action,
    );
    const rejected = expect(load).rejects.toMatchObject({ name: "AbortError" });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    h.controller.abort();
    await rejected;
    await expect(h.adapter.seek(12, h.action)).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(h.fake.currentTime).toBe(0);
    h.adapter.dispose();
  });
  it("does not touch media when URL resolution finishes after cancellation", async () => {
    const h = setup();
    let release!: (value: { url: string; mime: "video/mp4" }) => void;
    h.resolve.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const load = h.adapter.load(
      { provider: "html5", ref: "https://media.example/film.mp4" },
      h.action,
    );
    const rejected = expect(load).rejects.toMatchObject({ name: "AbortError" });
    h.controller.abort();
    release({ url: "https://media.example/late.mp4", mime: "video/mp4" });
    await rejected;
    expect(h.fake.src).toBe("");
    h.adapter.dispose();
  });
  it("preserves autoplay rejection for the engine and bounds metadata wait", async () => {
    vi.useFakeTimers();
    const h = setup();
    h.fake.play.mockRejectedValueOnce(
      new DOMException("blocked", "NotAllowedError"),
    );
    await expect(h.adapter.play(h.action)).rejects.toMatchObject({
      name: "NotAllowedError",
    });
    const load = h.adapter.load(
      { provider: "html5", ref: "https://media.example/film.mp4" },
      h.action,
    );
    const rejected = expect(load).rejects.toThrow("นานเกินไป");
    await vi.advanceTimersByTimeAsync(15_000);
    await rejected;
    h.adapter.dispose();
  });
  it("checks codec support and disposes a pending load", async () => {
    const h = setup();
    h.fake.canPlayType.mockReturnValueOnce("");
    await expect(
      h.adapter.load(
        { provider: "html5", ref: "https://media.example/film.mp4" },
        h.action,
      ),
    ).rejects.toThrow("ไม่รองรับ");
    const load = h.adapter.load(
      { provider: "html5", ref: "https://media.example/film.mp4" },
      h.action,
    );
    const rejected = expect(load).rejects.toMatchObject({ name: "AbortError" });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    h.adapter.dispose();
    await rejected;
    expect(h.fake.src).toBe("");
    expect(mediaErrorMessage({ code: 3 } as MediaError)).toContain("ถอดรหัส");
  });
  it("pauses late play completion after cancellation without touching a newer source", async () => {
    const h = setup();
    let release!: () => void;
    h.fake.play.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = () => {
            h.fake.paused = false;
            resolve();
          };
        }),
    );
    const playing = h.adapter.play(h.action);
    const rejected = expect(playing).rejects.toMatchObject({
      name: "AbortError",
    });
    h.controller.abort();
    await rejected;
    release();
    await Promise.resolve();
    expect(h.fake.paused).toBe(true);
    h.adapter.dispose();
  });
  it("renews signed media only while mounted and clears the renewal timer on disposal", async () => {
    vi.useFakeTimers();
    const fake = new FakeVideo();
    fake.load.mockImplementation(() => {
      if (fake.src) {
        fake.readyState = 3;
        fake.dispatchEvent(new Event("canplay"));
      }
    });
    const renew = vi.fn();
    const adapter = new Html5Adapter(
      fake as unknown as HTMLVideoElement,
      async () => ({
        url: "https://example.test/signed.webm?token=test",
        mime: "video/webm",
        refreshAfterMs: 1000,
      }),
      renew,
    );
    const controller = new AbortController();
    const action = {
      token: 1,
      signal: controller.signal,
      isCurrent: () => !controller.signal.aborted,
    };
    await adapter.load({ provider: "html5", ref: "private/path" }, action);
    await vi.advanceTimersByTimeAsync(1000);
    expect(renew).toHaveBeenCalledOnce();
    await adapter.load({ provider: "html5", ref: "private/path" }, action);
    adapter.dispose();
    await vi.advanceTimersByTimeAsync(1000);
    expect(renew).toHaveBeenCalledOnce();
  });
});
describe("HTML5 source boundary", () => {
  it("maps m4v/ogv and treats extensionless media as an unknown MIME hint", async () => {
    const client = createClient<Database>(
      "https://example.supabase.co",
      "sb_publishable_test",
      { auth: { persistSession: false } },
    );
    for (const [ref, mime] of [
      ["https://media.example/film.M4V#mp4/480p?x=1", "video/mp4"],
      ["https://media.example/film.ogv", "video/ogg"],
      ["https://media.example/asset?id=1", null],
    ] as const) {
      const result = await resolveHtml5Source(
        client,
        { provider: "html5", ref },
        "room-id",
        new AbortController().signal,
      );
      expect(result.mime).toBe(mime);
      expect(new URL(result.url).hash).toBe("");
    }
  });
  it("accepts direct HTTPS MP4/WebM and rejects pages, credentials and persisted Storage signatures", () => {
    expect(directVideoUrl(" https://media.example/film.webm?version=2 ")).toBe(
      "https://media.example/film.webm?version=2",
    );
    for (const value of [
      "http://media.example/film.mp4",
      "https://user:pass@media.example/film.mp4",
      "https://youtube.com/watch?v=test",
      "https://example.test/storage/v1/object/sign/videos/file.mp4?token=secret",
    ])
      expect(() => directVideoUrl(value)).toThrow();
  });
  it("signs only same-room private paths without modifying the canonical ref", async () => {
    const roomId = "00000000-0000-4000-8000-000000000002";
    const ref = `00000000-0000-4000-8000-000000000001/${roomId}/film.webm`;
    const fetch = vi.fn(async () =>
      Response.json({ signedURL: "/object/sign/videos/example?token=test" }),
    );
    const client = createClient<Database>(
      "https://example.supabase.co",
      "sb_publishable_test",
      { auth: { persistSession: false }, global: { fetch } },
    );
    const source = { provider: "html5" as const, ref };
    const result = await resolveHtml5Source(
      client,
      source,
      roomId,
      new AbortController().signal,
    );
    expect(result.refreshAfterMs).toBe(480_000);
    expect(result.mime).toBe("video/webm");
    expect(source.ref).toBe(ref);
    await expect(
      resolveHtml5Source(
        client,
        source,
        "00000000-0000-4000-8000-000000000003",
        new AbortController().signal,
      ),
    ).rejects.toThrow("ไม่ได้อยู่");
    expect(fetch).toHaveBeenCalledOnce();
  });
});
