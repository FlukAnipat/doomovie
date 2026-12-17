import type { PlayerAction, PlayerAdapter } from "./types";
import {
  playbackStateSchema,
  projectedPosition,
  sameSource,
  type PlaybackState,
} from "./state";
import { planSync } from "./sync-plan";
import type { ClockReading } from "./server-clock";

function usableClock(clock: ClockReading | null): clock is ClockReading {
  return (
    !!clock &&
    Number.isFinite(clock.now) &&
    Number.isFinite(clock.uncertaintyMs) &&
    clock.uncertaintyMs >= 0 &&
    clock.uncertaintyMs <= 1500
  );
}

export type SyncStatus =
  | "idle"
  | "loading"
  | "synced"
  | "limited"
  | "offline"
  | "chat-only"
  | "clock-pending"
  | "awaiting-gesture"
  | "awaiting-visible"
  | "starting"
  | "error";
export type SyncView = {
  status: SyncStatus;
  revision: number | null;
  drift: number;
  message: string;
};

/** Per-room, per-adapter lifecycle. No networking, timers, UI events or client Broadcast writes. */
export class SyncEngine {
  private state: PlaybackState | null = null;
  private loaded: PlaybackState["source"] = null;
  private mediaAttached = false;
  private connected = false;
  private retainDisconnectedMedia = false;
  private canPlay = true;
  private stopped = false;
  private gestureBlocked = false;
  private token = 0;
  private action = new AbortController();
  private sourceLoad: {
    source: NonNullable<PlaybackState["source"]>;
    abort: AbortController;
  } | null = null;
  private pending = false;
  private running: Promise<void> | null = null;
  private lastSeek = -Infinity;
  private endedRevision: number | null = null;
  private observedEnded = false;
  private soloHost = false;
  // A solo listener has nobody to catch up to. Start at the approved cue point
  // once, then follow actual media time through stalls and tab switches.
  private soloTarget: number | "player" | null = null;
  constructor(
    private adapter: PlayerAdapter,
    private clock: () => ClockReading | null,
    private emit: (view: SyncView) => void,
    private monotonicNow: () => number = () => performance.now(),
  ) {}

  /** Only caller-verified canonical DB/RPC snapshots belong here, never chat/Presence. */
  accept(value: unknown): "accepted" | "stale" | "invalid" {
    const parsed = playbackStateSchema.safeParse(value);
    if (!parsed.success || this.stopped) return "invalid";
    if (this.state && parsed.data.rev <= this.state.rev) return "stale";
    // Browser autoplay rejection belongs to the attached source. A new source
    // gets a fresh supported attempt (including the adapter's muted fallback).
    // Do not reset on ordinary revisions: a blocked source must not retry-loop.
    if (!sameSource(this.state?.source ?? null, parsed.data.source))
      this.gestureBlocked = false;
    else if (
      this.loaded?.provider === "youtube" &&
      parsed.data.status === "playing" &&
      this.adapter.snapshot().ended
    ) {
      // Consecutive requests can have the same video ID. Re-cue it on the
      // existing iframe so the last ENDED cannot finish the new revision.
      this.loaded = null;
    }
    this.soloTarget =
      this.soloHost &&
      this.connected &&
      this.state &&
      parsed.data.source?.provider === "youtube" &&
      parsed.data.status === "playing"
        ? parsed.data.position
        : null;
    if (this.soloTarget !== null) this.lastSeek = -Infinity;
    this.state = parsed.data;
    this.invalidate();
    this.tick();
    return "accepted";
  }
  setSoloHost(solo: boolean) {
    if (this.soloHost === solo || this.stopped) return;
    this.soloHost = solo;
    this.soloTarget = null;
    this.lastSeek = -Infinity;
    this.tick();
  }
  canonical(): PlaybackState | null {
    return this.state
      ? {
          ...this.state,
          source: this.state.source ? { ...this.state.source } : null,
        }
      : null;
  }
  setConnected(connected: boolean, retainMedia = false) {
    if (
      (this.connected === connected &&
        this.retainDisconnectedMedia === retainMedia) ||
      this.stopped
    )
      return;
    if (connected && !this.connected) this.lastSeek = -Infinity;
    this.connected = connected;
    this.retainDisconnectedMedia = retainMedia;
    this.invalidate();
    this.tick();
  }
  setCanPlay(canPlay: boolean) {
    if (this.canPlay === canPlay || this.stopped) return;
    this.canPlay = canPlay;
    this.invalidate();
    this.tick();
  }
  /** Call only after the adapter's explicit, user-gesture unlock has succeeded. */
  retryAfterGesture() {
    this.gestureBlocked = false;
    this.tick();
  }
  reload({ newPlayer = false, previousPosition = 0 } = {}) {
    if (this.stopped) return;
    if (newPlayer) this.gestureBlocked = false;
    if (this.soloTarget === "player")
      this.soloTarget = newPlayer ? previousPosition : null;
    if (!newPlayer && this.soloHost && previousPosition > 0)
      this.soloTarget = previousPosition;
    this.loaded = null;
    this.sourceLoad?.abort.abort();
    this.invalidate();
    this.tick();
  }
  private invalidate() {
    this.action.abort();
    this.action = new AbortController();
    this.token++;
    if (
      this.sourceLoad &&
      (!this.connected ||
        !this.canPlay ||
        !sameSource(this.sourceLoad.source, this.state?.source ?? null))
    ) {
      this.sourceLoad.abort.abort();
    }
  }
  private report(status: SyncStatus, message = "", drift = 0) {
    if (!this.stopped)
      this.emit({ status, message, drift, revision: this.state?.rev ?? null });
  }
  /** Caller invokes on ready/visibility and ~1s ticks, not high-frequency media events. */
  tick() {
    if (this.stopped) return;
    this.pending = true;
    if (!this.running)
      this.running = Promise.resolve()
        .then(() => this.drain())
        .finally(() => {
          this.running = null;
          if (this.pending && !this.stopped) this.tick();
        });
  }
  async flush() {
    while (this.running) await this.running;
  }
  private async drain() {
    while (this.pending && !this.stopped) {
      this.pending = false;
      const token = this.token;
      const signal = this.action.signal;
      const action: PlayerAction = {
        token,
        signal,
        isCurrent: () =>
          !this.stopped && token === this.token && !signal.aborted,
      };
      try {
        await this.apply(action);
      } catch (error) {
        if (!action.isCurrent()) continue;
        if (error instanceof Error && error.name === "NotAllowedError") {
          this.gestureBlocked = true;
          this.report("awaiting-gesture", "แตะเพื่ออนุญาตให้เล่นวิดีโอในเบราว์เซอร์นี้");
        } else if (
          error instanceof Error &&
          error.name === "PlayerTabHiddenError"
        ) {
          this.report("awaiting-visible", error.message);
        } else if (
          error instanceof Error &&
          error.name === "PlayerNotVisibleError"
        ) {
          this.report("limited", error.message);
        } else this.report("error", "ซิงก์วิดีโอไม่สำเร็จ กรุณาลองใหม่");
      }
    }
  }
  private async clear(action: PlayerAction) {
    if (this.mediaAttached) {
      this.loaded = null;
      this.soloTarget = null;
      this.observedEnded = false;
      this.endedRevision = null;
      await this.adapter.unload(action);
      if (action.isCurrent()) this.mediaAttached = false;
    }
  }
  private async apply(action: PlayerAction) {
    if (!this.canPlay) {
      await this.clear(action);
      if (action.isCurrent()) this.report("chat-only");
      return;
    }
    if (!this.connected) {
      if (this.retainDisconnectedMedia && this.mediaAttached && this.loaded) {
        // Suspend commands/playback, but keep the existing iframe and metadata.
        // This mode is never used for expired membership or explicit disconnect.
        if (!this.adapter.snapshot().ended) await this.adapter.pause(action);
      } else await this.clear(action);
      if (action.isCurrent()) this.report("offline");
      return;
    }
    const state = this.state;
    if (
      !state ||
      !state.source ||
      state.source.provider === "external" ||
      !(
        this.adapter.supports?.(state.source.provider) ??
        state.source.provider === this.adapter.provider
      )
    ) {
      await this.clear(action);
      if (action.isCurrent()) this.report(state?.source ? "chat-only" : "idle");
      return;
    }
    if (!sameSource(this.loaded, state.source)) {
      const nextClock =
        this.loaded?.provider === "youtube" &&
        state.source.provider === "youtube" &&
        state.status === "playing" &&
        !this.gestureBlocked
          ? this.clock()
          : null;
      this.report("loading");
      this.loaded = null;
      this.observedEnded = false;
      this.endedRevision = null;
      this.mediaAttached = true;
      const load = {
        source: { ...state.source },
        abort: new AbortController(),
      };
      this.sourceLoad?.abort.abort();
      this.sourceLoad = load;
      const loadAction: PlayerAction = {
        token: action.token,
        ...(usableClock(nextClock)
          ? {
              startOnLoad:
                typeof this.soloTarget === "number"
                  ? this.soloTarget
                  : projectedPosition(state, nextClock.now, null),
            }
          : {}),
        signal: load.abort.signal,
        isCurrent: () =>
          !this.stopped &&
          !load.abort.signal.aborted &&
          this.connected &&
          this.canPlay &&
          sameSource(load.source, this.state?.source ?? null),
      };
      await this.adapter.load(
        {
          provider: state.source.provider,
          ref: state.source.ref,
          ...(state.source.title === undefined
            ? {}
            : { title: state.source.title }),
        },
        loadAction,
      );
      if (loadAction.isCurrent()) {
        this.loaded = { ...state.source };
        this.lastSeek = -Infinity;
      }
      if (!action.isCurrent()) return;
    }
    if (this.gestureBlocked && state.status === "playing") {
      this.report("awaiting-gesture", "แตะเพื่ออนุญาตให้เล่นวิดีโอในเบราว์เซอร์นี้");
      return;
    }
    const clock = this.clock();
    if (state.status === "playing" && !usableClock(clock)) {
      this.report("clock-pending", "กำลังเทียบเวลากับเซิร์ฟเวอร์");
      return;
    }
    const snapshot = this.adapter.snapshot();
    if (state.source.provider === "youtube" && state.status === "playing") {
      if (snapshot.ended && !this.observedEnded) this.endedRevision = state.rev;
      this.observedEnded = !!snapshot.ended;
      if (this.endedRevision === state.rev) {
        // Preserve the provider's terminal event until the queue transaction
        // changes the revision. Clock drift must not replay or seek it away.
        this.report("synced");
        return;
      }
    }
    // This only changes local drift correction. A new revision or a second
    // member immediately restores alignment to the corresponding room action.
    const solo =
      this.soloHost &&
      state.source.provider === "youtube" &&
      state.status === "playing";
    const target = solo ? this.soloTarget : null;
    const plan = planSync(
      target === null
        ? state
        : {
            ...state,
            position: target === "player" ? snapshot.position : target,
          },
      snapshot,
      this.adapter.capabilities,
      state.status === "paused" || target !== null
        ? state.anchorAt
        : (clock?.now ?? state.anchorAt),
      this.monotonicNow() - this.lastSeek,
      this.adapter.syncPolicy,
    );
    // Check whether a new YouTube play is permitted before seeking a cued,
    // silent player to the room clock. Hidden playback stays pending locally;
    // returning to visibility still rejoins the authoritative room position.
    const operations =
      state.source.provider === "youtube" && !snapshot.playing
        ? [
            ...plan.operations.filter((operation) => operation.type === "play"),
            ...plan.operations.filter((operation) => operation.type !== "play"),
          ]
        : plan.operations;
    const seek = operations.find((operation) => operation.type === "seek");
    let positioned = false;
    for (const operation of operations) {
      if (!action.isCurrent()) return;
      switch (operation.type) {
        case "play":
          if (state.source.provider === "youtube" && seek) {
            positioned =
              (await this.adapter.play(action, {
                videoId: state.source.ref,
                startSeconds: seek.position,
              })) === "positioned";
          } else await this.adapter.play(action);
          if (!action.isCurrent()) return;
          if (positioned) this.lastSeek = this.monotonicNow();
          if (
            state.source.provider === "youtube" &&
            !this.adapter.snapshot().playing
          ) {
            // playVideo() returns before playback actually starts. Do not move
            // a still-cued/blocked player several minutes forward or claim sync.
            this.report("starting", "รอให้ตัวเล่นเริ่มเล่นในเครื่องนี้");
            return;
          }
          break;
        case "pause":
          await this.adapter.pause(action);
          break;
        case "rate":
          await this.adapter.setPlaybackRate(operation.rate, action);
          break;
        case "seek":
          if (positioned) break;
          if (state.source.provider === "youtube") {
            await this.adapter.seek(
              operation.position,
              action,
              state.status === "playing" &&
                (snapshot.duration === null ||
                  operation.position < snapshot.duration),
            );
          } else await this.adapter.seek(operation.position, action);
          if (action.isCurrent()) this.lastSeek = this.monotonicNow();
          break;
      }
    }
    if (
      action.isCurrent() &&
      solo &&
      this.soloHost &&
      !plan.blocked &&
      snapshot.playing
    )
      this.soloTarget = "player";
    if (action.isCurrent())
      this.report(
        plan.blocked ? "limited" : "synced",
        plan.blocked ? "แหล่งวิดีโอนี้รองรับการซิงก์บางส่วน" : "",
        plan.drift,
      );
  }
  /** Adapter owner must also dispose media/listeners on unmount in Step 7. */
  stop() {
    this.stopped = true;
    this.pending = false;
    this.action.abort();
    this.sourceLoad?.abort.abort();
  }
}
