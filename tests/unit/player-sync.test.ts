import { describe, expect, it, vi } from "vitest";
import { SyncEngine, type SyncView } from "@/lib/player/sync-engine";
import { planSync } from "@/lib/player/sync-plan";
import {
  playbackStateSchema,
  projectedPosition,
  type PlaybackState,
} from "@/lib/player/state";
import type {
  PlayerAdapter,
  PlayerAction,
  PlayerSnapshot,
} from "@/lib/player/types";

const by = "00000000-0000-4000-8000-000000000001";
function state(patch: Partial<PlaybackState> = {}): PlaybackState {
  return {
    source: { provider: "html5", ref: "https://media.example/film.mp4" },
    status: "playing",
    position: 10,
    anchorAt: 1_000_000,
    rev: 1,
    by,
    ...patch,
  };
}
const capabilities = {
  play: true,
  pause: true,
  seek: true,
  playbackRate: true,
};
function snapshot(patch: Partial<PlayerSnapshot> = {}): PlayerSnapshot {
  return {
    ready: true,
    playing: true,
    position: 10,
    duration: 100,
    playbackRate: 1,
    ...patch,
  };
}
function setup() {
  const views: SyncView[] = [];
  let current = snapshot({ playing: false, position: 0 });
  const adapter: PlayerAdapter = {
    provider: "html5",
    capabilities,
    snapshot: () => current,
    load: vi.fn(async (_source, action) => {
      if (action.isCurrent())
        current = snapshot({ playing: false, position: 0 });
    }),
    unload: vi.fn(async () => {
      current = snapshot({ ready: false, playing: false });
    }),
    play: vi.fn(async () => {
      current.playing = true;
    }),
    pause: vi.fn(async () => {
      current.playing = false;
    }),
    seek: vi.fn(async (position) => {
      current.position = position;
    }),
    setPlaybackRate: vi.fn(async (rate) => {
      current.playbackRate = rate;
    }),
  };
  let time = 0;
  const clock = vi.fn(() => ({ now: 1_000_000, uncertaintyMs: 10 }));
  const engine = new SyncEngine(
    adapter,
    clock,
    (view) => views.push(view),
    () => time,
  );
  return {
    engine,
    adapter,
    clock,
    views,
    advance: (ms: number) => {
      time += ms;
    },
    setSnapshot: (value: PlayerSnapshot) => {
      current = value;
    },
  };
}
describe("canonical playback contract and drift policy", () => {
  it("lets YouTube emit its actual ended event instead of pausing or seeking at projected duration", () => {
    const youtube = state({
      source: { provider: "youtube", ref: "abcdefghijk" },
    });
    expect(
      planSync(
        youtube,
        snapshot({ position: 99.3 }),
        capabilities,
        1_100_000,
        Infinity,
      ).operations,
    ).toEqual([]);
    expect(
      planSync(
        youtube,
        snapshot({ position: 100, playing: false, ended: true }),
        capabilities,
        1_100_000,
        Infinity,
      ).operations,
    ).toEqual([]);
    expect(
      planSync(
        youtube,
        snapshot({ position: 99.3, playing: false }),
        capabilities,
        1_100_000,
        Infinity,
      ).operations,
    ).toEqual([{ type: "play" }]);
    expect(
      planSync(
        { ...youtube, status: "paused" },
        snapshot({ position: 99.3 }),
        capabilities,
        1_100_000,
        Infinity,
      ).operations[0],
    ).toEqual({ type: "pause" });
  });
  it("rejects malformed authority and external/empty playing states", () => {
    for (const invalid of [
      state({ rev: -1 }),
      state({ rev: 1.5 }),
      state({ anchorAt: NaN }),
      state({ source: null }),
      state({
        source: { provider: "external", ref: "https://netflix.com/title/1" },
      }),
      { ...state(), host: true },
      state({ by: "untrusted" }),
    ])
      expect(playbackStateSchema.safeParse(invalid).success).toBe(false);
  });
  it("projects seconds from epoch milliseconds, clamps duration and future anchors", () => {
    expect(projectedPosition(state(), 1_002_000, 100)).toBe(12);
    expect(projectedPosition(state(), 999_000, 100)).toBe(10);
    expect(projectedPosition(state(), 1_200_000, 100)).toBe(100);
    expect(
      projectedPosition(state({ status: "paused" }), 1_200_000, null),
    ).toBe(10);
  });
  it("uses deadband, bounded rate nudge, hard-seek threshold and cooldown", () => {
    expect(
      planSync(state(), snapshot(), capabilities, 1_000_000, Infinity)
        .operations,
    ).toEqual([]);
    expect(
      planSync(
        state(),
        snapshot({ position: 9 }),
        capabilities,
        1_000_000,
        Infinity,
      ).operations,
    ).toEqual([{ type: "rate", rate: 1.03 }]);
    expect(
      planSync(
        state(),
        snapshot({ position: 11 }),
        capabilities,
        1_000_000,
        Infinity,
      ).operations,
    ).toEqual([{ type: "rate", rate: 0.97 }]);
    expect(
      planSync(
        state(),
        snapshot({ position: 2 }),
        capabilities,
        1_000_000,
        Infinity,
      ).operations,
    ).toEqual([{ type: "seek", position: 10 }]);
    expect(
      planSync(state(), snapshot({ position: 2 }), capabilities, 1_000_000, 100)
        .operations,
    ).toEqual([]);
    expect(
      planSync(
        state(),
        snapshot({ playbackRate: 1.03 }),
        capabilities,
        1_000_000,
        Infinity,
      ).operations,
    ).toEqual([{ type: "rate", rate: 1 }]);
  });
  it("pauses before aligning paused state, does not loop play at the end, and respects capabilities", () => {
    expect(
      planSync(
        state({ status: "paused" }),
        snapshot({ position: 5 }),
        capabilities,
        1_000_000,
        Infinity,
      ).operations,
    ).toEqual([{ type: "pause" }, { type: "seek", position: 10 }]);
    expect(
      planSync(
        state({ position: 100 }),
        snapshot({ position: 100, playing: false }),
        capabilities,
        1_000_000,
        Infinity,
      ).operations,
    ).toEqual([]);
    const limited = planSync(
      state(),
      snapshot({ playing: false, position: 0 }),
      { play: false, pause: false, seek: false, playbackRate: false },
      1_000_000,
      Infinity,
    );
    expect(limited.operations).toEqual([]);
    expect(limited.blocked).toBe(true);
    expect(
      planSync(
        state(),
        snapshot({ ready: false }),
        capabilities,
        1_000_000,
        Infinity,
      ).blocked,
    ).toBe(true);
  });
});

describe("serialized, cancellation-aware sync engine", () => {
  it("resumes the solo listener at the actual stop after one hidden minute, then rejoins room time for a second member", async () => {
    const h = setup();
    h.adapter.supports = () => true;
    h.engine.setConnected(true);
    h.engine.setSoloHost(true);
    const source = { provider: "youtube" as const, ref: "abcdefghijk" };
    h.engine.accept(state({ source, status: "paused", position: 0 }));
    await h.engine.flush();
    h.engine.accept(state({ source, rev: 2, position: 0 }));
    await h.engine.flush();
    h.engine.tick();
    await h.engine.flush();
    h.setSnapshot(snapshot({ playing: false, position: 12 }));
    h.clock.mockReturnValue({ now: 1_072_000, uncertaintyMs: 10 });
    h.engine.tick();
    await h.engine.flush();
    expect(h.adapter.snapshot()).toMatchObject({ position: 12, playing: true });
    expect(h.adapter.seek).not.toHaveBeenCalled();
    h.engine.setSoloHost(false);
    await h.engine.flush();
    expect(h.adapter.seek).toHaveBeenCalledExactlyOnceWith(
      72,
      expect.anything(),
      true,
    );
    h.engine.stop();
  });
  it("does not jump to the room's third minute merely because playVideo returned", async () => {
    const h = setup();
    h.adapter.supports = () => true;
    vi.mocked(h.adapter.play).mockResolvedValue(undefined);
    h.clock.mockReturnValue({ now: 1_180_000, uncertaintyMs: 10 });
    h.engine.setConnected(true);
    h.engine.accept(
      state({
        source: { provider: "youtube", ref: "abcdefghijk" },
        position: 0,
      }),
    );
    await h.engine.flush();
    expect(h.adapter.play).toHaveBeenCalled();
    expect(h.adapter.seek).not.toHaveBeenCalled();
    expect(h.views.at(-1)?.status).toBe("starting");
    // Only a real provider PLAYING snapshot permits alignment to room time.
    h.setSnapshot(snapshot({ playing: true, position: 0, duration: 300 }));
    h.engine.tick();
    await h.engine.flush();
    expect(h.adapter.seek).toHaveBeenCalledWith(180, expect.anything(), true);
    expect(h.views.at(-1)?.status).toBe("synced");
    h.engine.stop();
  });
  it("does not resume a song paused by the owner before visible recovery", async () => {
    const h = setup();
    h.engine.setConnected(true);
    h.engine.accept(state());
    await h.engine.flush();
    h.engine.accept(state({ rev: 2, status: "paused", position: 25 }));
    await h.engine.flush();
    vi.mocked(h.adapter.play).mockClear();
    h.engine.tick();
    await h.engine.flush();
    expect(h.adapter.play).not.toHaveBeenCalled();
    expect(h.engine.canonical()?.status).toBe("paused");
    h.engine.stop();
  });
  it.each(["chat-only", "disconnected"] as const)(
    "never plays during local recovery in %s mode",
    async (mode) => {
      const h = setup();
      h.engine.setConnected(true);
      h.engine.accept(state());
      await h.engine.flush();
      if (mode === "chat-only") h.engine.setCanPlay(false);
      else h.engine.setConnected(false);
      await h.engine.flush();
      vi.mocked(h.adapter.play).mockClear();
      h.engine.tick();
      await h.engine.flush();
      expect(h.adapter.play).not.toHaveBeenCalled();
      h.engine.stop();
    },
  );
  it("uses the latest canonical source and revision on recovery instead of stale local state", async () => {
    const h = setup();
    h.engine.setConnected(true);
    h.engine.accept(state());
    await h.engine.flush();
    const next = {
      provider: "html5" as const,
      ref: "https://media.example/new.mp4",
    };
    h.engine.accept(state({ rev: 4, source: next, position: 42 }));
    h.engine.tick();
    await h.engine.flush();
    expect(h.adapter.load).toHaveBeenLastCalledWith(next, expect.anything());
    expect(h.engine.canonical()?.rev).toBe(4);
    expect(h.adapter.seek).toHaveBeenLastCalledWith(42, expect.anything());
    h.engine.stop();
  });
  it("reports a silent hidden source as pending before any clock seek and rejoins only on visible recovery", async () => {
    const h = setup();
    h.adapter.supports = () => true;
    let hidden = true;
    vi.mocked(h.adapter.play).mockImplementation(async () => {
      if (hidden) {
        const error = new Error("waiting for visibility");
        error.name = "PlayerTabHiddenError";
        throw error;
      }
      h.setSnapshot(snapshot({ playing: true, position: 0 }));
    });
    h.clock.mockReturnValue({ now: 1_060_000, uncertaintyMs: 10 });
    h.engine.setConnected(true);
    h.engine.accept(
      state({
        source: { provider: "youtube", ref: "abcdefghijk" },
        position: 0,
      }),
    );
    await h.engine.flush();
    expect(h.views.at(-1)?.status).toBe("awaiting-visible");
    expect(h.adapter.seek).not.toHaveBeenCalled();
    expect(h.engine.canonical()?.status).toBe("playing");
    hidden = false;
    h.engine.tick();
    await h.engine.flush();
    expect(h.adapter.seek).toHaveBeenCalledWith(60, expect.anything(), true);
    expect(h.views.at(-1)?.status).toBe("synced");
    h.engine.stop();
  });
  it("does not seek twice when a cued YouTube song starts at the projected room time", async () => {
    const h = setup();
    h.adapter.supports = () => true;
    vi.mocked(h.adapter.play).mockImplementation(async (_, start) => {
      h.setSnapshot(snapshot({ position: start!.startSeconds }));
      return "positioned" as const;
    });
    h.clock.mockReturnValue({ now: 1_040_000, uncertaintyMs: 10 });
    h.engine.setConnected(true);
    h.engine.accept(
      state({ source: { provider: "youtube", ref: "abcdefghijk" } }),
    );
    await h.engine.flush();
    expect(h.adapter.play).toHaveBeenCalledWith(expect.anything(), {
      videoId: "abcdefghijk",
      startSeconds: 50,
    });
    expect(h.adapter.seek).not.toHaveBeenCalled();
    expect(h.views.at(-1)?.status).toBe("synced");
    h.engine.stop();
  });
  it("retries autoplay for a new song without retrying a blocked song on every revision", async () => {
    const h = setup();
    vi.mocked(h.adapter.play).mockRejectedValueOnce(
      new DOMException("blocked", "NotAllowedError"),
    );
    h.engine.setConnected(true);
    h.engine.accept(state());
    await h.engine.flush();
    expect(h.views.at(-1)?.status).toBe("awaiting-gesture");
    h.engine.accept(state({ rev: 2 }));
    await h.engine.flush();
    expect(h.adapter.play).toHaveBeenCalledTimes(1);
    h.engine.accept(
      state({
        rev: 3,
        source: { provider: "html5", ref: "https://media.example/next.mp4" },
      }),
    );
    await h.engine.flush();
    expect(h.adapter.play).toHaveBeenCalledTimes(2);
    expect(h.views.at(-1)?.status).toBe("synced");
    h.engine.stop();
  });
  it("does not turn an ended source into paused while retaining it for reconnect", async () => {
    const h = setup();
    h.engine.setConnected(true);
    h.engine.accept(state());
    await h.engine.flush();
    vi.mocked(h.adapter.pause).mockClear();
    h.setSnapshot(snapshot({ playing: false, ended: true, position: 100 }));
    h.engine.setConnected(false, true);
    await h.engine.flush();
    expect(h.adapter.pause).not.toHaveBeenCalled();
    expect(h.adapter.unload).not.toHaveBeenCalled();
    expect(h.adapter.snapshot().ended).toBe(true);
    h.engine.stop();
  });
  it("retains a paused media instance through transient reconnect and resumes against fresh canonical state", async () => {
    const h = setup();
    h.engine.setConnected(true);
    h.engine.accept(state());
    await h.engine.flush();
    h.engine.setConnected(false, true);
    await h.engine.flush();
    expect(h.adapter.pause).toHaveBeenCalled();
    expect(h.adapter.unload).not.toHaveBeenCalled();
    expect(h.views.at(-1)!.status).toBe("offline");
    h.engine.accept(state({ rev: 2, status: "paused", position: 35 }));
    await h.engine.flush();
    h.engine.setConnected(true);
    await h.engine.flush();
    expect(h.adapter.load).toHaveBeenCalledOnce();
    expect(h.adapter.seek).toHaveBeenLastCalledWith(35, expect.anything());
    expect(h.adapter.snapshot().playing).toBe(false);
    h.engine.setConnected(false, true);
    await h.engine.flush();
    h.engine.setConnected(false, false); // Membership expired: never retain media.
    await h.engine.flush();
    expect(h.adapter.unload).toHaveBeenCalledOnce();
    h.engine.stop();
  });
  it("preserves YouTube ended against a lagging clock until a new playback revision", async () => {
    const h = setup();
    h.adapter.supports = () => true;
    const youtube = state({
      source: { provider: "youtube", ref: "abcdefghijk" },
    });
    h.engine.setConnected(true);
    h.engine.accept(youtube);
    await h.engine.flush();
    vi.mocked(h.adapter.play).mockClear();
    vi.mocked(h.adapter.seek).mockClear();
    h.setSnapshot(snapshot({ position: 100, playing: false, ended: true }));
    h.engine.tick();
    await h.engine.flush();
    h.setSnapshot(snapshot({ position: 100, playing: false, ended: false }));
    h.engine.tick();
    await h.engine.flush();
    expect(h.adapter.play).not.toHaveBeenCalled();
    expect(h.adapter.seek).not.toHaveBeenCalled();
    h.engine.accept({ ...youtube, rev: 2, position: 0 });
    await h.engine.flush();
    expect(h.adapter.play).toHaveBeenCalledOnce();
    h.engine.stop();
  });
  it("reports invisible media as limited, not synced or gesture-blocked, and resumes after visibility returns", async () => {
    const h = setup();
    const invisible = new Error("เลื่อนกลับมาที่ตัวเล่น YouTube เพื่อเล่นต่อ");
    invisible.name = "PlayerNotVisibleError";
    vi.mocked(h.adapter.play).mockRejectedValueOnce(invisible);
    h.engine.setConnected(true);
    h.engine.accept(state());
    await h.engine.flush();
    expect(h.views.at(-1)).toMatchObject({
      status: "limited",
      message: invisible.message,
    });
    h.engine.tick();
    await h.engine.flush();
    expect(h.views.at(-1)!.status).toBe("synced");
    expect(h.adapter.play).toHaveBeenCalledTimes(2);
    expect(h.engine.canonical()!.rev).toBe(1);
    h.engine.stop();
  });
  it("coalesces a burst of revisions to one load and the newest canonical position", async () => {
    const h = setup();
    h.engine.setConnected(true);
    for (let rev = 1; rev <= 100; rev++)
      h.engine.accept(state({ rev, position: rev / 2, status: "paused" }));
    await h.engine.flush();
    expect(h.adapter.load).toHaveBeenCalledOnce();
    expect(h.adapter.seek).toHaveBeenCalledExactlyOnceWith(
      50,
      expect.anything(),
    );
    expect(h.engine.canonical()!.rev).toBe(100);
    h.engine.stop();
  });
  it("loads, seeks and plays once; ignores duplicate/out-of-order revisions without publishing", async () => {
    const h = setup();
    h.engine.setConnected(true);
    expect(h.engine.accept(state())).toBe("accepted");
    await h.engine.flush();
    expect(h.adapter.load).toHaveBeenCalledOnce();
    expect(h.adapter.seek).toHaveBeenCalledWith(10, expect.anything());
    expect(h.adapter.play).toHaveBeenCalledOnce();
    expect(h.engine.accept(state())).toBe("stale");
    expect(h.engine.accept(state({ rev: 0 }))).toBe("stale");
    h.engine.tick();
    await h.engine.flush();
    expect(h.adapter.load).toHaveBeenCalledOnce();
    expect(h.adapter.play).toHaveBeenCalledOnce();
    const copy = h.engine.canonical()!;
    copy.position = 999;
    expect(h.engine.canonical()!.position).toBe(10);
    h.engine.stop();
  });
  it("keeps one source load across newer same-source revisions, but applies only the latest playback target", async () => {
    const h = setup();
    let release!: () => void;
    let firstAction!: PlayerAction;
    vi.mocked(h.adapter.load).mockImplementationOnce((_source, action) => {
      firstAction = action;
      return new Promise<void>((resolve) => {
        release = resolve;
      });
    });
    h.engine.setConnected(true);
    h.engine.accept(state());
    await Promise.resolve();
    h.engine.accept(state({ rev: 2, status: "paused", position: 20 }));
    expect(firstAction.signal.aborted).toBe(false);
    expect(firstAction.isCurrent()).toBe(true);
    release();
    await h.engine.flush();
    expect(h.adapter.load).toHaveBeenCalledOnce();
    expect(h.adapter.play).not.toHaveBeenCalled();
    expect(h.adapter.seek).toHaveBeenCalledWith(20, expect.anything());
    expect(h.engine.canonical()!.rev).toBe(2);
    h.engine.stop();
  });
  it.each(["offline", "chat-only", "stop"] as const)(
    "still cancels a pending source load on %s",
    async (reason) => {
      const h = setup();
      let release!: () => void;
      let loading!: PlayerAction;
      vi.mocked(h.adapter.load).mockImplementationOnce((_source, action) => {
        loading = action;
        return new Promise<void>((resolve) => {
          release = resolve;
        });
      });
      h.engine.setConnected(true);
      h.engine.accept(state());
      await Promise.resolve();
      if (reason === "offline") h.engine.setConnected(false);
      else if (reason === "chat-only") h.engine.setCanPlay(false);
      else h.engine.stop();
      expect(loading.signal.aborted).toBe(true);
      expect(loading.isCurrent()).toBe(false);
      release();
      await h.engine.flush();
      expect(h.adapter.play).not.toHaveBeenCalled();
      h.engine.stop();
    },
  );
  it("uses a bounded YouTube correction deadband without changing the HTML5 default", () => {
    const policy = {
      playingSeekThreshold: 1.5,
      pausedSeekThreshold: 0.35,
      seekCooldownMs: 5000,
    };
    const caps = { ...capabilities, playbackRate: false };
    const near = snapshot({ position: 9.3 });
    expect(
      planSync(state(), near, caps, 1_000_000, 6000, policy).operations,
    ).toEqual([]);
    expect(
      planSync(state(), near, caps, 1_000_000, 6000).operations,
    ).toContainEqual({ type: "seek", position: 10 });
    expect(
      planSync(
        state(),
        snapshot({ position: 7 }),
        caps,
        1_000_000,
        6000,
        policy,
      ).operations,
    ).toContainEqual({ type: "seek", position: 10 });
    expect(
      planSync(
        state(),
        snapshot({ position: 7 }),
        caps,
        1_000_000,
        1000,
        policy,
      ).operations,
    ).toEqual([]);
  });
  it("does not auto-play again after an autoplay rejection until explicitly unlocked", async () => {
    const h = setup();
    const denied = new Error("private browser details");
    denied.name = "NotAllowedError";
    vi.mocked(h.adapter.play).mockRejectedValueOnce(denied);
    h.engine.setConnected(true);
    h.engine.accept(state());
    await h.engine.flush();
    expect(h.views.at(-1)!.status).toBe("awaiting-gesture");
    h.engine.tick();
    await h.engine.flush();
    expect(h.adapter.play).toHaveBeenCalledOnce();
    h.engine.accept(state({ rev: 2, position: 11 }));
    await h.engine.flush();
    expect(h.adapter.play).toHaveBeenCalledOnce();
    h.engine.retryAfterGesture();
    await h.engine.flush();
    expect(h.adapter.play).toHaveBeenCalledTimes(2);
    expect(h.views.at(-1)!.status).toBe("synced");
    h.engine.stop();
  });
  it("unloads on offline/chat-only/empty/external; reconnect uses the current authoritative target", async () => {
    const h = setup();
    h.engine.setConnected(true);
    h.engine.accept(state());
    await h.engine.flush();
    h.engine.setConnected(false);
    await h.engine.flush();
    expect(h.adapter.unload).toHaveBeenCalledOnce();
    expect(h.views.at(-1)!.status).toBe("offline");
    h.clock.mockReturnValue({ now: 1_005_000, uncertaintyMs: 10 });
    h.engine.setConnected(true);
    await h.engine.flush();
    expect(h.adapter.seek).toHaveBeenLastCalledWith(15, expect.anything());
    h.engine.setCanPlay(false);
    await h.engine.flush();
    expect(h.views.at(-1)!.status).toBe("chat-only");
    h.engine.setCanPlay(true);
    h.engine.accept(
      state({
        rev: 2,
        status: "paused",
        source: { provider: "external", ref: "https://netflix.com/title/1" },
      }),
    );
    await h.engine.flush();
    expect(h.views.at(-1)!.status).toBe("chat-only");
    h.engine.accept(state({ rev: 3, status: "paused", source: null }));
    await h.engine.flush();
    expect(h.views.at(-1)!.status).toBe("idle");
    h.engine.stop();
  });
  it("waits for a usable clock and readiness without issuing playback operations", async () => {
    const h = setup();
    h.clock.mockReturnValue({ now: 1_000_000, uncertaintyMs: 2000 });
    h.engine.setConnected(true);
    h.engine.accept(state());
    await h.engine.flush();
    expect(h.views.at(-1)!.status).toBe("clock-pending");
    expect(h.adapter.play).not.toHaveBeenCalled();
    h.clock.mockReturnValue({ now: 1_000_000, uncertaintyMs: 10 });
    h.setSnapshot(snapshot({ ready: false }));
    h.engine.tick();
    await h.engine.flush();
    expect(h.views.at(-1)!.status).toBe("limited");
    expect(h.adapter.seek).not.toHaveBeenCalled();
    h.engine.stop();
  });
  it("unloads partially loaded media when a source is cleared during an async load", async () => {
    const h = setup();
    let release!: () => void;
    vi.mocked(h.adapter.load).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    h.engine.setConnected(true);
    h.engine.accept(state());
    await Promise.resolve();
    h.engine.accept(state({ rev: 2, status: "paused", source: null }));
    release();
    await h.engine.flush();
    expect(h.adapter.unload).toHaveBeenCalledOnce();
    expect(h.adapter.play).not.toHaveBeenCalled();
    expect(h.views.at(-1)!.status).toBe("idle");
    h.engine.stop();
  });
  it("applies paused alignment without a reliable clock and reloads only when source identity changes", async () => {
    const h = setup();
    h.clock.mockReturnValue({ now: 1_000_000, uncertaintyMs: 2000 });
    h.engine.setConnected(true);
    h.engine.accept(state({ status: "paused" }));
    await h.engine.flush();
    expect(h.adapter.seek).toHaveBeenCalledWith(10, expect.anything());
    h.engine.accept(
      state({
        rev: 2,
        status: "paused",
        source: {
          provider: "html5",
          ref: "https://media.example/film.mp4",
          title: "ชื่อใหม่",
        },
      }),
    );
    await h.engine.flush();
    expect(h.adapter.load).toHaveBeenCalledOnce();
    h.engine.accept(
      state({
        rev: 3,
        status: "paused",
        source: { provider: "html5", ref: "https://media.example/other.mp4" },
      }),
    );
    await h.engine.flush();
    expect(h.adapter.load).toHaveBeenCalledTimes(2);
    h.engine.stop();
  });
  it("cancels an in-flight load on stop without follow-up operations or late UI updates", async () => {
    const h = setup();
    let release!: () => void;
    vi.mocked(h.adapter.load).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    h.engine.setConnected(true);
    h.engine.accept(state());
    await Promise.resolve();
    h.engine.stop();
    const count = h.views.length;
    release();
    await h.engine.flush();
    expect(h.adapter.play).not.toHaveBeenCalled();
    expect(h.views).toHaveLength(count);
    expect(h.engine.accept(state({ rev: 2 }))).toBe("invalid");
  });
});
