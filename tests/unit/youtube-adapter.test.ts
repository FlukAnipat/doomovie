import { afterEach, describe, expect, it, vi } from "vitest";
import { YouTubeAdapter } from "@/lib/player/youtube-adapter";
import {
  loadYouTubeApi,
  youtubeError,
  type YouTubeApi,
  type YouTubeOptions,
} from "@/lib/player/youtube-api";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
function setup() {
  const host = { replaceChildren: vi.fn() } as unknown as HTMLElement;
  vi.stubGlobal("document", {
    createElement: () => ({}),
    visibilityState: "visible",
  });
  vi.stubGlobal("window", { location: { origin: "https://doomovie.example" } });
  vi.stubGlobal("getComputedStyle", () => ({ position: "static" }));
  let intersection: IntersectionObserverCallback;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: IntersectionObserverCallback) {
        intersection = callback;
      }
      observe() {}
      disconnect = vi.fn();
    },
  );
  let options: YouTubeOptions;
  const iframe = { allow: "encrypted-media" } as HTMLIFrameElement;
  class Player {
    volume = 80;
    muted = false;
    setVolume = vi.fn((value: number) => {
      this.volume = value;
    });
    getVolume = () => this.volume;
    mute = vi.fn(() => {
      this.muted = true;
    });
    unMute = vi.fn(() => {
      this.muted = false;
    });
    isMuted = () => this.muted;
    state = -1;
    loadVideoById = vi.fn(() => {
      this.state = 3;
      options.events.onStateChange({ data: 3, target: this });
    });
    cueVideoById = vi.fn(() => {
      this.state = 5;
      options.events.onStateChange({ data: 5, target: this });
    });
    playVideo = vi.fn(() => {
      this.state = 1;
      options.events.onStateChange({ data: 1, target: this });
    });
    pauseVideo = vi.fn(() => {
      this.state = 2;
    });
    seekTo = vi.fn();
    getPlayerState = () => this.state;
    getCurrentTime = () => 12;
    getDuration = () => 120;
    getPlaybackRate = () => 1;
    getIframe = () => iframe;
    destroy = vi.fn();
    constructor(_element: HTMLElement, config: YouTubeOptions) {
      options = config;
      instances.push(this);
    }
  }
  const instances: Player[] = [];
  const api: YouTubeApi = { Player };
  const abort = new AbortController();
  const action = {
    token: 1,
    signal: abort.signal,
    isCurrent: () => !abort.signal.aborted,
  };
  const loader = vi.fn(async () => api);
  const onChange = vi.fn();
  const adapter = new YouTubeAdapter(host, onChange, loader);
  return {
    adapter,
    action,
    abort,
    instances,
    api,
    loader,
    onChange,
    iframe,
    host,
    options: () => options,
    ready: async () => {
      await Promise.resolve();
      await Promise.resolve();
      options.events.onReady({ target: instances[0]! });
    },
    visible: (ratio = 1) =>
      intersection(
        [{ intersectionRatio: ratio } as IntersectionObserverEntry],
        {} as IntersectionObserver,
      ),
  };
}
describe("YouTube official API adapter", () => {
  it("recovers only progressing playback, keeps audio and ignores late errors after teardown", async () => {
    const h = setup();
    const videoId = "abcdefghijk";
    const load = h.adapter.load(
      { provider: "youtube", ref: videoId },
      h.action,
    );
    await h.ready();
    await load;
    h.visible();
    const widget = h.instances[0]!;
    h.adapter.setLocalAudio(27, false);
    await h.adapter.play(h.action);
    const events = h.options().events;
    for (const position of [42, 54, 76, 93]) {
      widget.state = 1;
      widget.getCurrentTime = () => position;
      widget.getDuration = () => 120;
      events.onStateChange({ data: 1, target: widget });
      expect(h.adapter.snapshot().playing).toBe(true);
      widget.state = -1;
      widget.getCurrentTime = widget.getDuration = () => 0;
      events.onError({ data: 5 });
      expect(h.adapter.retryMediaError("lmnopqrstuv")).toBe(false);
      if (position === 93) break;
      expect(h.adapter.retryMediaError(videoId)).toBe(true);
      expect(widget.loadVideoById).toHaveBeenLastCalledWith({
        videoId,
        startSeconds: position,
      });
      expect(h.adapter.snapshot()).toMatchObject({
        duration: 120,
        position,
        ended: false,
        playing: false,
      });
      expect(h.adapter.audioSnapshot()).toEqual({ volume: 27, muted: false });
    }
    expect(h.adapter.retryMediaError(videoId)).toBe(false);
    expect(widget.loadVideoById).toHaveBeenCalledTimes(3);
    expect(widget.seekTo).not.toHaveBeenCalled();
    expect(widget.mute).not.toHaveBeenCalled();
    await h.adapter.unload(h.action);
    h.onChange.mockClear();
    events.onError({ data: 5 });
    expect(h.onChange).not.toHaveBeenCalled();
    expect(h.adapter.retryMediaError(videoId)).toBe(false);
    h.adapter.dispose();
  });
  it.each([-1, 0])(
    "keeps sound and the next song when autoplay is blocked in state %i",
    async (blockedState) => {
      const h = setup();
      const first = h.adapter.load(
        { provider: "youtube", ref: "abcdefghijk" },
        h.action,
      );
      await h.ready();
      await first;
      h.visible();
      await h.adapter.play(h.action);
      const player = h.instances[0]!;
      player.state = 0;
      h.options().events.onStateChange({ data: 0, target: player });
      player.loadVideoById.mockImplementationOnce(() => {
        player.state = blockedState;
        h.options().events.onAutoplayBlocked();
      });
      const action = { ...h.action, token: 2, startOnLoad: 4 };
      await h.adapter.load({ provider: "youtube", ref: "lmnopqrstuv" }, action);
      expect(player.loadVideoById).toHaveBeenCalledExactlyOnceWith({
        videoId: "lmnopqrstuv",
        startSeconds: 4,
      });
      await expect(h.adapter.play(action)).rejects.toMatchObject({
        name: "NotAllowedError",
      });
      expect(player.mute).not.toHaveBeenCalled();
      if (blockedState === 0)
        expect(player.cueVideoById).toHaveBeenLastCalledWith({
          videoId: "lmnopqrstuv",
          startSeconds: 4,
        });
      expect(h.adapter.snapshot()).toMatchObject({
        ready: true,
        playing: false,
        ended: false,
      });
      h.adapter.resumeAfterGesture();
      expect(h.adapter.snapshot().playing).toBe(true);
      h.adapter.dispose();
    },
  );
  it("starts a late cued song at room time once without an audible intro or audio changes", async () => {
    const h = setup();
    const load = h.adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    await h.ready();
    await load;
    h.visible();
    const widget = h.instances[0]!;
    h.adapter.setLocalAudio(37, false);
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    const start = { videoId: "abcdefghijk", startSeconds: 42.5 };
    await expect(h.adapter.play(h.action, start)).rejects.toMatchObject({
      name: "PlayerTabHiddenError",
    });
    expect(widget.loadVideoById).not.toHaveBeenCalled();
    Object.defineProperty(document, "visibilityState", { value: "visible" });
    h.adapter.beginLocalRecovery();
    expect(await h.adapter.play(h.action, start)).toBe("positioned");
    await h.adapter.play(h.action, start);
    expect(widget.loadVideoById).toHaveBeenCalledExactlyOnceWith(start);
    expect(widget.playVideo).not.toHaveBeenCalled();
    expect(widget.seekTo).not.toHaveBeenCalled();
    expect(h.adapter.audioSnapshot()).toEqual({ volume: 37, muted: false });
    h.adapter.dispose();
  });
  it("does not reissue play on sync ticks while a provider attempt is pending", async () => {
    const h = setup();
    let now = 0;
    vi.stubGlobal("performance", { now: () => now });
    const load = h.adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    await h.ready();
    await load;
    h.visible();
    const widget = h.instances[0]!;
    widget.playVideo.mockImplementation(() => {
      widget.state = 3;
      h.options().events.onStateChange({ data: 3, target: widget });
    });
    for (let tick = 0; tick < 60; tick++) {
      now += 1000;
      await h.adapter.play(h.action);
    }
    expect(widget.playVideo).toHaveBeenCalledTimes(1);
    h.adapter.beginLocalRecovery(); // Returning while already buffering is not a retry.
    await h.adapter.play(h.action);
    expect(widget.playVideo).toHaveBeenCalledTimes(1);
    await h.adapter.play({ ...h.action, token: h.action.token + 1 });
    expect(widget.playVideo).toHaveBeenCalledTimes(2);
    h.adapter.resumeAfterGesture(); // A real gesture remains a supported retry.
    expect(widget.playVideo).toHaveBeenCalledTimes(3);
    h.adapter.dispose();
  });
  it("keeps native volume when recovery starts but the provider never responds", async () => {
    const h = setup();
    const load = h.adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    await h.ready();
    await load;
    h.visible();
    h.adapter.setLocalAudio(57, false);
    const widget = h.instances[0]!;
    widget.playVideo.mockImplementation(() => {});
    h.adapter.beginLocalRecovery();
    await h.adapter.play(h.action);
    expect(widget.getVolume()).toBe(57);
    expect(widget.isMuted()).toBe(false);
    widget.volume = 31; // Native provider volume still wins.
    expect(h.adapter.audioSnapshot().volume).toBe(31);
    h.adapter.dispose();
  });
  it("never zeros audio while visible recovery is still waiting for PLAYING", async () => {
    const h = setup();
    let now = 0;
    let next = 0;
    const frames = new Map<number, FrameRequestCallback>();
    vi.stubGlobal("performance", { now: () => now });
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      frames.set(++next, callback);
      return next;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
    const load = h.adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    await h.ready();
    await load;
    h.visible();
    h.adapter.setLocalAudio(60, false);
    h.adapter.beginLocalRecovery();
    expect(h.instances[0]!.volume).toBe(60);
    expect(h.adapter.audioSnapshot().volume).toBe(60);
    expect(frames.size).toBe(0);
    await h.adapter.play(h.action);
    const advance = (ms: number) => {
      now = ms;
      const callbacks = [...frames.values()];
      frames.clear();
      callbacks.forEach((callback) => callback(now));
    };
    advance(200);
    expect(h.instances[0]!.volume).toBe(60);
    expect(h.adapter.audioSnapshot().volume).toBe(60);
    advance(400);
    expect(h.instances[0]!.volume).toBe(60);
    expect(h.instances[0]!.muted).toBe(false);
    h.adapter.dispose();
  });
  it("never unmutes a muted recovery or schedules a fade that could overwrite a volume choice", async () => {
    const h = setup();
    const frames = new Map<number, FrameRequestCallback>();
    let id = 0;
    vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => {
      frames.set(++id, callback);
      return id;
    });
    vi.stubGlobal("cancelAnimationFrame", (key: number) => frames.delete(key));
    const load = h.adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    await h.ready();
    await load;
    h.visible();
    h.adapter.setLocalAudio(40, true);
    h.adapter.beginLocalRecovery();
    expect(h.instances[0]!.muted).toBe(true);
    expect(h.instances[0]!.volume).toBe(40);
    h.adapter.setLocalAudio(40, false);
    h.adapter.beginLocalRecovery();
    await h.adapter.play(h.action);
    expect(frames.size).toBe(0);
    h.adapter.setLocalAudio(22, true);
    expect(frames.size).toBe(0);
    expect(h.adapter.audioSnapshot()).toEqual({ volume: 22, muted: true });
    h.adapter.dispose();
  });
  it("suppresses the local recovery PLAYING transition but preserves later native clicks", async () => {
    const h = setup();
    const load = h.adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    await h.ready();
    await load;
    h.visible();
    h.adapter.beginLocalRecovery();
    h.onChange.mockClear();
    h.instances[0]!.state = 1;
    h.options().events.onStateChange({ data: 1, target: h.instances[0]! });
    expect(h.onChange).not.toHaveBeenCalledWith(true, "playing");
    expect(h.onChange).toHaveBeenCalledWith(true);
    h.onChange.mockClear();
    h.instances[0]!.state = 2;
    h.options().events.onStateChange({ data: 2, target: h.instances[0]! });
    expect(h.onChange).toHaveBeenCalledWith(true, "paused");
    h.adapter.dispose();
  });
  it("uses the visible fixed mini-player rectangle instead of its offscreen slot without allowing hidden-tab play", async () => {
    const h = setup();
    Object.assign(window, { innerWidth: 390, innerHeight: 844 });
    h.host.getBoundingClientRect = () =>
      ({
        left: 12,
        right: 368,
        top: 400,
        bottom: 600,
        width: 356,
        height: 200,
      }) as DOMRect;
    Object.assign(h.host, {
      parentElement: {
        getBoundingClientRect: () => ({
          left: 0,
          right: 390,
          top: -800,
          bottom: -600,
        }),
      },
    });
    vi.stubGlobal("getComputedStyle", (element: unknown) =>
      element === h.host
        ? { position: "fixed" }
        : { overflowX: "hidden", overflowY: "hidden" },
    );
    const load = h.adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    await h.ready();
    await load;
    await h.adapter.play(h.action);
    expect(h.adapter.snapshot().playing).toBe(true);
    Object.assign(document, { visibilityState: "hidden" });
    await expect(h.adapter.play(h.action)).rejects.toMatchObject({
      name: "PlayerTabHiddenError",
    });
    h.adapter.dispose();
  });
  it("reuses the official iframe for the next song without resetting local audio or starting it hidden", async () => {
    const h = setup();
    const first = h.adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    await h.ready();
    await first;
    h.visible();
    h.adapter.setLocalAudio(63, false);
    await h.adapter.play(h.action);
    const player = h.instances[0]!;
    const plays = player.playVideo.mock.calls.length;
    Object.assign(document, { visibilityState: "hidden" });
    await h.adapter.load({ provider: "youtube", ref: "lmnopqrstuv" }, h.action);
    expect(h.instances).toHaveLength(1);
    expect(player.destroy).not.toHaveBeenCalled();
    expect(player.cueVideoById).toHaveBeenLastCalledWith({
      videoId: "lmnopqrstuv",
    });
    expect(h.adapter.audioSnapshot()).toEqual({ volume: 63, muted: false });
    await expect(h.adapter.play(h.action)).rejects.toMatchObject({
      name: "PlayerTabHiddenError",
    });
    expect(player.playVideo).toHaveBeenCalledTimes(plays);
    Object.assign(document, { visibilityState: "visible" });
    h.visible();
    await h.adapter.play(h.action);
    expect(h.adapter.snapshot().playing).toBe(true);
    h.adapter.dispose();
  });
  it("cancels a pending next-song cue and tears down the retained iframe on abort", async () => {
    const h = setup();
    const first = h.adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    await h.ready();
    await first;
    h.instances[0]!.cueVideoById.mockImplementation(() => {});
    const next = h.adapter.load(
      { provider: "youtube", ref: "lmnopqrstuv" },
      h.action,
    );
    expect(h.adapter.snapshot().ready).toBe(false);
    h.abort.abort();
    await expect(next).rejects.toMatchObject({ name: "AbortError" });
    expect(h.instances[0]!.destroy).toHaveBeenCalledOnce();
    h.adapter.dispose();
  });
  it("does not publish transient pauses from an app seek as room commands", async () => {
    vi.useFakeTimers();
    const h = setup();
    const load = h.adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    await h.ready();
    await load;
    h.visible();
    await h.adapter.play(h.action);
    await h.adapter.seek(35, h.action, true);
    h.onChange.mockClear();
    h.instances[0]!.state = 2;
    h.options().events.onStateChange({ data: 2, target: h.instances[0]! });
    expect(h.onChange).not.toHaveBeenCalledWith(true, "paused");
    expect(h.onChange).toHaveBeenCalledWith(true);
    // Once the seek settles, actual native clicks still control the room.
    await vi.advanceTimersByTimeAsync(1001);
    h.instances[0]!.state = 1;
    h.options().events.onStateChange({ data: 1, target: h.instances[0]! });
    h.onChange.mockClear();
    h.instances[0]!.state = 2;
    h.options().events.onStateChange({ data: 2, target: h.instances[0]! });
    expect(h.onChange).toHaveBeenCalledWith(true, "paused");
    h.adapter.dispose();
  });
  it("distinguishes visible native clicks from app-issued sync transitions", async () => {
    const h = setup();
    const load = h.adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    await h.ready();
    await load;
    h.visible();
    h.onChange.mockClear();
    h.instances[0]!.state = 1;
    h.options().events.onStateChange({ data: 1, target: h.instances[0]! });
    expect(h.onChange).toHaveBeenCalledWith(true, "playing");
    h.onChange.mockClear();
    await h.adapter.pause(h.action);
    h.instances[0]!.state = 2;
    h.options().events.onStateChange({ data: 2, target: h.instances[0]! });
    expect(h.onChange).not.toHaveBeenCalledWith(true, "paused");
    h.adapter.dispose();
  });
  it("requests immediate reconciliation for native play/pause, without a room write or blocking ENDED", async () => {
    const h = setup();
    const load = h.adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    await h.ready();
    await load;
    for (const state of [1, 2]) {
      h.onChange.mockClear();
      h.instances[0]!.state = state;
      h.options().events.onStateChange({
        data: state,
        target: h.instances[0]!,
      });
      expect(h.onChange).toHaveBeenCalledExactlyOnceWith(true);
    }
    h.onChange.mockClear();
    h.options().events.onStateChange({ data: 0, target: h.instances[0]! });
    expect(h.onChange).toHaveBeenCalledExactlyOnceWith(false);
    h.adapter.dispose();
  });
  it("does not pause an already playing video for a hidden-tab intersection event, but still honors shared pause", async () => {
    const h = setup();
    const load = h.adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    await h.ready();
    await load;
    h.visible();
    await h.adapter.play(h.action);
    Object.assign(document, { visibilityState: "hidden" });
    h.visible(0);
    expect(h.instances[0]!.pauseVideo).not.toHaveBeenCalled();
    expect(h.adapter.snapshot().playing).toBe(true);
    expect(document.visibilityState).toBe("hidden");
    await expect(h.adapter.play(h.action)).rejects.toMatchObject({
      name: "PlayerTabHiddenError",
    });
    expect(h.instances[0]!.playVideo).toHaveBeenCalledOnce();
    await h.adapter.pause(h.action);
    expect(h.instances[0]!.pauseVideo).toHaveBeenCalledOnce();
    expect(h.adapter.snapshot().playing).toBe(false);
    h.adapter.dispose();
  });
  it("still pauses an actually scrolled-offscreen player while the document is visible", async () => {
    const h = setup();
    const load = h.adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    await h.ready();
    await load;
    h.visible();
    await h.adapter.play(h.action);
    h.visible(0);
    expect(h.instances[0]!.pauseVideo).toHaveBeenCalledOnce();
    h.adapter.dispose();
  });
  it("rechecks actual clipping when a React reveal has overtaken the observer, without allowing hidden playback", async () => {
    const h = setup();
    const load = h.adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    await h.ready();
    await load;
    Object.assign(window, { innerWidth: 1000, innerHeight: 700 });
    h.host.getBoundingClientRect = () =>
      ({
        left: 10,
        right: 410,
        top: 10,
        bottom: 210,
        width: 400,
        height: 200,
      }) as DOMRect;
    await h.adapter.play(h.action);
    expect(h.instances[0]!.playVideo).toHaveBeenCalledOnce();
    Object.assign(document, { visibilityState: "hidden" });
    await expect(h.adapter.play(h.action)).rejects.toMatchObject({
      name: "PlayerTabHiddenError",
    });
    Object.assign(document, { visibilityState: "visible" });
    h.host.getBoundingClientRect = () =>
      ({
        left: 10,
        right: 410,
        top: 650,
        bottom: 850,
        width: 400,
        height: 200,
      }) as DOMRect;
    await expect(h.adapter.play(h.action)).rejects.toMatchObject({
      name: "PlayerNotVisibleError",
    });
    h.adapter.dispose();
  });
  it("applies bounded local volume/mute before readiness without issuing playback commands", async () => {
    const h = setup();
    h.adapter.setLocalAudio(150, true);
    expect(h.adapter.audioSnapshot()).toEqual({ volume: 100, muted: true });
    const load = h.adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    await h.ready();
    await load;
    expect(h.instances[0]!.setVolume).toHaveBeenCalledWith(100);
    expect(h.instances[0]!.mute).toHaveBeenCalledOnce();
    h.adapter.setLocalAudio(25, false);
    expect(h.adapter.audioSnapshot()).toEqual({ volume: 25, muted: false });
    h.adapter.setLocalAudio(Number.NaN, true);
    expect(h.adapter.audioSnapshot()).toEqual({ volume: 25, muted: false });
    h.instances[0]!.volume = 30;
    h.instances[0]!.muted = true;
    expect(h.adapter.audioSnapshot()).toEqual({ volume: 30, muted: true });
    expect(h.instances[0]!.playVideo).not.toHaveBeenCalled();
    expect(h.instances[0]!.pauseVideo).not.toHaveBeenCalled();
    h.adapter.dispose();
  });
  it("cues without autoplay, exposes capabilities, gates visibility, seeks and destroys", async () => {
    const h = setup();
    const load = h.adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    await h.ready();
    await load;
    expect(h.options().playerVars).toEqual({
      controls: 1,
      disablekb: 1,
      autoplay: 0,
      playsinline: 1,
      origin: "https://doomovie.example",
    });
    expect(h.iframe.allow).toContain("autoplay");
    expect(h.iframe.allow).toContain("encrypted-media");
    expect(h.iframe.allowFullscreen).toBe(true);
    expect(h.adapter.capabilities.playbackRate).toBe(false);
    expect(h.adapter.snapshot()).toMatchObject({
      ready: true,
      duration: 120,
      position: 12,
    });
    await expect(h.adapter.play(h.action)).rejects.toMatchObject({
      name: "PlayerNotVisibleError",
    });
    expect(h.instances[0]!.playVideo).not.toHaveBeenCalled();
    h.visible();
    await h.adapter.play(h.action);
    expect(h.instances[0]!.playVideo).toHaveBeenCalledOnce();
    await h.adapter.pause(h.action);
    await h.adapter.seek(10, h.action);
    expect(h.instances[0]!.seekTo).toHaveBeenCalledWith(10, true);
    h.adapter.dispose();
    expect(h.instances[0]!.destroy).toHaveBeenCalledOnce();
    await expect(h.adapter.play(h.action)).rejects.toMatchObject({
      name: "AbortError",
    });
  });
  it("retries blocked visible autoplay muted once, then respects a repeated browser block", async () => {
    const h = setup();
    const load = h.adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    await h.ready();
    await load;
    h.visible();
    h.options().events.onAutoplayBlocked();
    expect(h.adapter.audioSnapshot().muted).toBe(true);
    expect(h.instances[0]!.mute).toHaveBeenCalledOnce();
    expect(h.adapter.consumeGestureRecovery()).toBe(true);
    h.options().events.onAutoplayBlocked();
    await expect(h.adapter.play(h.action)).rejects.toMatchObject({
      name: "NotAllowedError",
    });
    h.options().events.onStateChange({ data: 1, target: h.instances[0]! });
    expect(h.adapter.consumeGestureRecovery()).toBe(true);
    expect(h.adapter.consumeGestureRecovery()).toBe(false);
    await expect(h.adapter.play(h.action)).resolves.toBeUndefined();
    expect(h.instances[0]!.mute).toHaveBeenCalledOnce();
    h.adapter.dispose();
  });
  it("never attempts muted autoplay for an offscreen player", async () => {
    const h = setup();
    const load = h.adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    await h.ready();
    await load;
    h.options().events.onAutoplayBlocked();
    expect(h.instances[0]!.mute).not.toHaveBeenCalled();
    expect(h.instances[0]!.playVideo).not.toHaveBeenCalled();
    h.adapter.dispose();
  });
  it("notifies sync immediately on becoming visible, without playing a paused room itself", async () => {
    const h = setup();
    const load = h.adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    await h.ready();
    await load;
    h.onChange.mockClear();
    h.visible();
    expect(h.onChange).toHaveBeenCalledOnce();
    expect(h.onChange).toHaveBeenCalledWith(true);
    expect(h.instances[0]!.playVideo).not.toHaveBeenCalled();
    h.visible();
    expect(h.onChange).toHaveBeenCalledOnce();
    h.adapter.dispose();
  });
  it("reports the ended event without requesting a resync that could replay before queue advancement", async () => {
    const h = setup();
    const load = h.adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    await h.ready();
    await load;
    h.onChange.mockClear();
    h.instances[0]!.state = 0;
    h.options().events.onStateChange({ data: 0, target: h.instances[0]! });
    expect(h.adapter.snapshot().ended).toBe(true);
    expect(h.onChange).toHaveBeenCalledExactlyOnceWith(false);
    h.adapter.dispose();
  });
  it("immediately retries muted autoplay when a blocked cued player resets to unstarted", async () => {
    const h = setup();
    const load = h.adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    await h.ready();
    await load;
    h.visible();
    const player = h.instances[0]!;
    player.playVideo.mockImplementationOnce(() => {
      player.state = -1;
      h.options().events.onAutoplayBlocked();
    });
    await h.adapter.play(h.action);
    expect(player.playVideo).toHaveBeenCalledTimes(2);
    expect(player.mute).toHaveBeenCalledOnce();
    expect(h.adapter.snapshot()).toMatchObject({ ready: true, playing: true });
    expect(h.adapter.audioSnapshot().muted).toBe(true);
    h.adapter.dispose();
  });
  it("keeps a previously cued unstarted player controllable after both autoplay attempts are denied", async () => {
    const h = setup();
    const load = h.adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    await h.ready();
    await load;
    h.visible();
    const player = h.instances[0]!;
    player.playVideo.mockImplementation(() => {
      player.state = -1;
      h.options().events.onAutoplayBlocked();
    });
    await h.adapter.play(h.action);
    expect(player.playVideo).toHaveBeenCalledTimes(2);
    expect(h.adapter.snapshot()).toMatchObject({ ready: true, playing: false });
    await expect(h.adapter.play(h.action)).rejects.toMatchObject({
      name: "NotAllowedError",
    });
    expect(player.playVideo).toHaveBeenCalledTimes(2);
    player.playVideo.mockImplementation(() => {
      player.state = 1;
      h.options().events.onStateChange({ data: 1, target: player });
    });
    h.adapter.resumeAfterGesture();
    expect(h.adapter.snapshot().playing).toBe(true);
    h.adapter.dispose();
  });
  it("does not send pause then play when aligning a cued viewer to a playing room", async () => {
    const h = setup();
    const load = h.adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    await h.ready();
    await load;
    h.visible();
    await h.adapter.seek(20, h.action, true);
    await h.adapter.play(h.action);
    expect(h.instances[0]!.pauseVideo).not.toHaveBeenCalled();
    expect(h.instances[0]!.playVideo).toHaveBeenCalledOnce();
    expect(h.adapter.consumeGestureRecovery()).toBe(false);
    h.adapter.dispose();
  });
  it("deduplicates asynchronous playback across elapsed time until acknowledgement or an explicit gesture", async () => {
    vi.useFakeTimers();
    const h = setup();
    const load = h.adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    await h.ready();
    await load;
    h.visible();
    const player = h.instances[0]!;
    player.playVideo.mockImplementation(() => {});
    await h.adapter.play(h.action);
    await h.adapter.play(h.action);
    expect(player.playVideo).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(2100);
    await h.adapter.play(h.action);
    expect(player.playVideo).toHaveBeenCalledTimes(1);
    h.adapter.resumeAfterGesture();
    expect(player.playVideo).toHaveBeenCalledTimes(2);
    player.state = 1;
    h.options().events.onStateChange({ data: 1, target: player });
    await h.adapter.play(h.action);
    expect(player.playVideo).toHaveBeenCalledTimes(2);
    expect(h.adapter.consumeGestureRecovery()).toBe(true);
    h.adapter.dispose();
  });
  it.each([100, 101, 150, 153, 2, 5])(
    "reports actionable official error %s",
    async (code) => {
      const h = setup();
      const load = h.adapter.load(
        { provider: "youtube", ref: "abcdefghijk" },
        h.action,
      );
      await h.ready();
      await load;
      h.options().events.onError({ data: code });
      expect(h.adapter.failure()).toBe(youtubeError(code));
      expect(h.adapter.snapshot().ready).toBe(false);
      h.adapter.dispose();
    },
  );
  it("cancels before shared script completion and never constructs a stale player", async () => {
    const h = setup();
    let release!: (api: YouTubeApi) => void;
    const adapter = new YouTubeAdapter(
      { replaceChildren: vi.fn() } as unknown as HTMLElement,
      undefined,
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const load = adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    h.abort.abort();
    await expect(load).rejects.toMatchObject({ name: "AbortError" });
    release(h.api);
    await Promise.resolve();
    expect(h.instances).toHaveLength(0);
    adapter.dispose();
  });
  it("times out an unready player and destroys its iframe", async () => {
    vi.useFakeTimers();
    const h = setup();
    const load = h.adapter.load(
      { provider: "youtube", ref: "abcdefghijk" },
      h.action,
    );
    const assertion = expect(load).rejects.toThrow("YouTube ยังไม่พร้อม");
    await vi.advanceTimersByTimeAsync(15_000);
    await assertion;
    expect(h.instances[0]!.destroy).toHaveBeenCalledOnce();
    h.adapter.dispose();
  });
  it("shares one lazy official script and restores an existing callback", async () => {
    const previous = vi.fn();
    const appendChild = vi.fn();
    const script = {
      dataset: {},
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    vi.stubGlobal("document", {
      createElement: () => script,
      head: { appendChild },
    });
    vi.stubGlobal("window", { onYouTubeIframeAPIReady: previous });
    const first = loadYouTubeApi();
    const second = loadYouTubeApi();
    expect(first).toBe(second);
    expect(appendChild).toHaveBeenCalledOnce();
    expect(script).toMatchObject({ src: "https://www.youtube.com/iframe_api" });
    const api = { Player: class {} } as unknown as YouTubeApi;
    window.YT = api;
    window.onYouTubeIframeAPIReady?.();
    await expect(first).resolves.toBe(api);
    expect(previous).toHaveBeenCalledOnce();
    expect(window.onYouTubeIframeAPIReady).toBe(previous);
  });
});
