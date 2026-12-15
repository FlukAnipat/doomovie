import type { PlayerAction, PlayerAdapter, Source } from "./types";
import { recordPlaybackDiagnostic } from "./playback-diagnostics";
import {
  loadYouTubeApi,
  youtubeError,
  type YouTubeApi,
  type YouTubePlayer,
} from "./youtube-api";

function abortError() {
  return new DOMException("ยกเลิก YouTube แล้ว", "AbortError");
}
export class YouTubeAdapter implements PlayerAdapter {
  readonly provider = "youtube" as const;
  readonly capabilities = {
    play: true,
    pause: true,
    seek: true,
    playbackRate: false,
  };
  readonly syncPolicy = {
    playingSeekThreshold: 1.5,
    pausedSeekThreshold: 0.35,
    seekCooldownMs: 5000,
  };
  private player: YouTubePlayer | null = null;
  private disposed = false;
  private generation = 0;
  private pendingCancel: (() => void) | null = null;
  private pendingCue: ((error?: Error) => void) | null = null;
  private error = "";
  private autoplayBlocked = false;
  private mutedAutoplayAttempted = false;
  private gestureRecovered = false;
  private recoveringLocally = false;
  private recoveryFade: {
    target: number;
    applied: number;
    frame: number | null;
  } | null = null;
  private transport: { state: 1 | 2; at: number } | null = null;
  private lastStableState: 1 | 2 | 5 | null = null;
  private syncTransitionUntil = -Infinity;
  private visible = false;
  private apiReady = false;
  private cued = false;
  private localVolume = 80;
  private localMuted = false;
  private observer: IntersectionObserver | null = null;
  constructor(
    private host: HTMLElement,
    private onChange: (
      resync?: boolean,
      nativeStatus?: "playing" | "paused",
    ) => void = () => {},
    private apiLoader: () => Promise<YouTubeApi> = loadYouTubeApi,
  ) {}

  snapshot() {
    const player = this.apiReady ? this.player : null;
    const state = player?.getPlayerState() ?? -1;
    const duration = player?.getDuration() ?? 0;
    return {
      ready: Boolean(
        player &&
        !this.pendingCue &&
        !this.error &&
        ([0, 1, 2, 5].includes(state) || (state === -1 && this.cued)),
      ),
      playing: state === 1,
      position: Math.max(0, player?.getCurrentTime() ?? 0),
      duration: duration > 0 && Number.isFinite(duration) ? duration : null,
      playbackRate: player?.getPlaybackRate() ?? 1,
      ended: state === 0,
    };
  }
  failure() {
    return this.error;
  }
  audioSnapshot() {
    const volume = this.apiReady ? this.player?.getVolume?.() : undefined;
    const muted = this.apiReady ? this.player?.isMuted?.() : undefined;
    if (!this.recoveryFade && volume !== undefined && Number.isFinite(volume))
      this.localVolume = Math.max(0, Math.min(100, volume));
    if (muted !== undefined) this.localMuted = muted;
    return { volume: this.localVolume, muted: this.localMuted };
  }
  private isVisible() {
    if (document.visibilityState !== "visible") return false;
    // React can reveal/resize the host between observer delivery and play().
    // Recheck real clipping, not a stale offscreen entry; never spoof visibility.
    if (typeof this.host.getBoundingClientRect !== "function")
      return this.visible;
    const rect = this.host.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    let left = Math.max(0, rect.left);
    let right = Math.min(window.innerWidth, rect.right);
    let top = Math.max(0, rect.top);
    let bottom = Math.min(window.innerHeight, rect.bottom);
    // The in-page mini-player is fixed to the viewport, outside the original
    // stage's scroll clipping. Use its real screen rectangle, not that slot.
    const viewportFixed = getComputedStyle(this.host).position === "fixed";
    for (
      let parent = viewportFixed ? null : this.host.parentElement;
      parent;
      parent = parent.parentElement
    ) {
      const style = getComputedStyle(parent);
      const bounds = parent.getBoundingClientRect();
      if (/auto|scroll|hidden|clip/.test(style.overflowX)) {
        left = Math.max(left, bounds.left);
        right = Math.min(right, bounds.right);
      }
      if (/auto|scroll|hidden|clip/.test(style.overflowY)) {
        top = Math.max(top, bounds.top);
        bottom = Math.min(bottom, bounds.bottom);
      }
    }
    return (
      (Math.max(0, right - left) * Math.max(0, bottom - top)) /
        (rect.width * rect.height) >
      0.5
    );
  }
  setLocalAudio(volume: number, muted: boolean) {
    if (!Number.isFinite(volume)) return;
    this.cancelRecoveryFade();
    recordPlaybackDiagnostic("audio", { volume, muted });
    this.localVolume = Math.max(0, Math.min(100, volume));
    this.localMuted = muted;
    if (!this.apiReady || !this.player) return;
    this.player.setVolume?.(this.localVolume);
    if (muted) this.player.mute?.();
    else this.player.unMute?.();
  }
  /** Called only by an actual local UI gesture, never a shared room write. */
  resumeAfterGesture() {
    if (!this.apiReady || !this.player || !this.isVisible()) return;
    this.autoplayBlocked = false;
    this.gestureRecovered = true;
    this.transport = null;
    this.requestTransport(1);
    this.onChange();
  }
  consumeGestureRecovery() {
    const recovered = this.gestureRecovered;
    this.gestureRecovered = false;
    return recovered;
  }
  /** Marks subsequent provider transitions as local synchronization, never a
   * room control gesture. Does not play, seek, unmute or grant visibility. */
  beginLocalRecovery() {
    if (this.apiReady && !this.snapshot().playing && this.isVisible()) {
      this.recoveringLocally = true;
      this.audioSnapshot();
      if (
        !this.recoveryFade &&
        !this.localMuted &&
        this.localVolume > 0 &&
        this.player?.setVolume &&
        typeof requestAnimationFrame === "function"
      ) {
        this.recoveryFade = {
          target: this.localVolume,
          applied: 0,
          frame: null,
        };
        this.player.setVolume(0);
      }
    }
  }
  private cancelRecoveryFade(restore = true) {
    const fade = this.recoveryFade;
    this.recoveryFade = null;
    if (!fade) return;
    if (fade.frame !== null) cancelAnimationFrame(fade.frame);
    if (restore) this.player?.setVolume?.(fade.target);
  }
  private finishRecoveryFade() {
    const fade = this.recoveryFade;
    if (!fade || fade.frame !== null) return;
    const started = performance.now();
    const tick = () => {
      if (this.recoveryFade !== fade || this.disposed) return;
      const actual = this.player?.getVolume?.();
      if (actual !== undefined && Math.abs(actual - fade.applied) > 1) {
        // A native provider volume gesture wins over our short transition.
        this.cancelRecoveryFade(false);
        this.localVolume = Math.max(0, Math.min(100, actual));
        return;
      }
      if (
        !this.isVisible() ||
        this.player?.getPlayerState() !== 1 ||
        this.player.isMuted?.()
      ) {
        this.cancelRecoveryFade();
        return;
      }
      const progress = Math.min(1, (performance.now() - started) / 400);
      fade.applied = Math.round(fade.target * progress);
      this.player.setVolume?.(fade.applied);
      if (progress >= 1) {
        this.recoveryFade = null;
        return;
      }
      fade.frame = requestAnimationFrame(tick);
    };
    fade.frame = requestAnimationFrame(tick);
  }
  private requestTransport(state: 1 | 2) {
    if (!this.apiReady || !this.player) return;
    if (this.player.getPlayerState() === state) {
      this.transport = null;
      return;
    }
    const now = performance.now();
    if (this.transport?.state === state && now - this.transport.at < 2000)
      return;
    this.transport = { state, at: now };
    recordPlaybackDiagnostic("transport", { state });
    if (state === 1) this.player.playVideo();
    else this.player.pauseVideo();
  }
  private check(action: PlayerAction) {
    if (this.disposed || !action.isCurrent()) throw abortError();
    if (this.error) throw new Error(this.error);
  }
  private clear() {
    this.cancelRecoveryFade();
    // Preserve native YouTube audio choices too, including changes just before next.
    try {
      this.audioSnapshot();
    } catch {
      /* Provider teardown must remain cancellable. */
    }
    this.generation++;
    this.pendingCancel?.();
    this.pendingCancel = null;
    this.pendingCue?.(abortError());
    this.pendingCue = null;
    this.observer?.disconnect();
    this.observer = null;
    const player = this.player;
    this.player = null;
    try {
      player?.destroy();
    } finally {
      this.host.replaceChildren();
    }
    this.visible = false;
    this.apiReady = false;
    this.cued = false;
    this.transport = null;
    this.lastStableState = null;
    this.syncTransitionUntil = -Infinity;
    this.gestureRecovered = false;
    this.recoveringLocally = false;
  }
  async load(source: Source, action: PlayerAction) {
    if (this.disposed || !action.isCurrent()) throw abortError();
    if (
      source.provider !== "youtube" ||
      !/^[A-Za-z0-9_-]{11}$/.test(source.ref)
    )
      throw new Error("รหัสวิดีโอ YouTube ไม่ถูกต้อง");
    recordPlaybackDiagnostic("cue", { reused: !!this.player && this.apiReady });
    this.cancelRecoveryFade();
    if (
      this.player &&
      this.apiReady &&
      !this.error &&
      !this.pendingCancel &&
      !this.pendingCue
    ) {
      // Keep the official iframe, its local audio settings and fullscreen
      // session. Cueing is not a playback request: play() still checks actual
      // visibility, and browser/provider autoplay restrictions still apply.
      this.audioSnapshot();
      this.cued = false;
      this.transport = null;
      this.lastStableState = null;
      this.autoplayBlocked = false;
      this.mutedAutoplayAttempted = false;
      this.gestureRecovered = false;
      this.recoveringLocally = false;
      this.syncTransitionUntil = performance.now() + 1000;
      const player = this.player;
      const generation = this.generation;
      await new Promise<void>((resolve, reject) => {
        const finish = (error?: Error) => {
          if (this.pendingCue !== finish) return;
          this.pendingCue = null;
          clearTimeout(timer);
          action.signal.removeEventListener("abort", abort);
          if (error) reject(error);
          else resolve();
        };
        const abort = () => {
          finish(abortError());
          if (generation === this.generation) this.clear();
        };
        const timer = setTimeout(() => {
          finish(new Error("YouTube ยังไม่พร้อม ตรวจสอบเครือข่ายแล้วลองโหลดใหม่"));
          if (generation === this.generation) this.clear();
        }, 15_000);
        this.pendingCue = finish;
        action.signal.addEventListener("abort", abort, { once: true });
        try {
          player.cueVideoById({ videoId: source.ref });
        } catch (error) {
          finish(
            error instanceof Error ? error : new Error("เปลี่ยนวิดีโอไม่สำเร็จ"),
          );
          if (generation === this.generation) this.clear();
        }
      });
      this.check(action);
      return;
    }
    this.clear();
    this.error = "";
    this.autoplayBlocked = false;
    this.mutedAutoplayAttempted = false;
    const generation = this.generation;
    const current = () =>
      !this.disposed && generation === this.generation && action.isCurrent();
    // Script loading is shared, but a canceled instance never creates a player later.
    const api = await new Promise<YouTubeApi>((resolve, reject) => {
      const abort = () => reject(abortError());
      this.pendingCancel = abort;
      action.signal.addEventListener("abort", abort, { once: true });
      this.apiLoader()
        .then(resolve, reject)
        .finally(() => {
          action.signal.removeEventListener("abort", abort);
          if (this.pendingCancel === abort) this.pendingCancel = null;
        });
    });
    if (!current()) throw abortError();
    const mount = document.createElement("div");
    this.host.replaceChildren(mount);
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        action.signal.removeEventListener("abort", abort);
        if (this.pendingCancel === cancel) this.pendingCancel = null;
        if (error) reject(error);
        else resolve();
      };
      const cancel = () => finish(abortError());
      const abort = () => {
        finish(abortError());
        if (generation === this.generation) this.clear();
      };
      const timer = setTimeout(() => {
        finish(new Error("YouTube ยังไม่พร้อม ตรวจสอบเครือข่ายแล้วลองโหลดใหม่"));
        if (generation === this.generation) this.clear();
      }, 15_000);
      this.pendingCancel = cancel;
      action.signal.addEventListener("abort", abort, { once: true });
      try {
        const player = new api.Player(mount, {
          width: "100%",
          height: "100%",
          playerVars: {
            playsinline: 1,
            controls: 1,
            disablekb: 1,
            autoplay: 0,
            origin: window.location.origin,
          },
          events: {
            onReady: (event) => {
              if (!current()) {
                event.target.destroy();
                return;
              }
              this.apiReady = true;
              this.setLocalAudio(this.localVolume, this.localMuted);
              const iframe = event.target.getIframe();
              iframe.referrerPolicy = "strict-origin-when-cross-origin";
              // Delegate the widget's supported feature, not Chrome's user gesture policy.
              if (!/(?:^|;)\s*autoplay(?:\s|;|$)/.test(iframe.allow ?? "")) {
                iframe.allow = [iframe.allow, "autoplay"]
                  .filter(Boolean)
                  .join("; ");
              }
              iframe.allowFullscreen = true;
              event.target.cueVideoById({ videoId: source.ref });
            },
            onStateChange: (event) => {
              if (this.disposed || generation !== this.generation) return;
              const audio = this.audioSnapshot();
              recordPlaybackDiagnostic("provider-state", {
                state: event.data,
                position: this.player?.getCurrentTime() ?? 0,
                duration: this.player?.getDuration() ?? 0,
                ...audio,
              });
              const previousStable = this.lastStableState;
              if (event.data === 1 || event.data === 2 || event.data === 5)
                this.lastStableState = event.data;
              if (event.data === 5) {
                this.cued = true;
                this.pendingCue?.();
              }
              if (event.data === 1) {
                this.gestureRecovered ||= this.autoplayBlocked;
                this.autoplayBlocked = false;
              }
              const appIssued =
                this.transport !== null || this.recoveringLocally;
              if (event.data === 1 && this.recoveringLocally)
                this.finishRecoveryFade();
              if (event.data === 1) this.recoveringLocally = false;
              if (this.transport?.state === event.data) this.transport = null;
              if (event.data === 5 || event.data === 1 || event.data === 2)
                finish();
              // Report unmatched native toggles separately. The controller hook
              // verifies room permission before publishing; viewers still resync.
              // App-issued transitions and ENDED never become user commands.
              const nativeStatus =
                !appIssued &&
                performance.now() >= this.syncTransitionUntil &&
                this.cued &&
                this.isVisible() &&
                ((event.data === 2 && previousStable === 1) ||
                  (event.data === 1 &&
                    (previousStable === 2 || previousStable === 5)))
                  ? event.data === 1
                    ? "playing"
                    : event.data === 2
                      ? "paused"
                      : undefined
                  : undefined;
              if (nativeStatus) this.onChange(true, nativeStatus);
              else this.onChange(event.data === 1 || event.data === 2);
            },
            onError: (event) => {
              if (this.disposed || generation !== this.generation) return;
              this.recoveringLocally = false;
              this.cancelRecoveryFade();
              recordPlaybackDiagnostic("provider-error", { state: event.data });
              this.error = youtubeError(event.data);
              this.pendingCue?.(new Error(this.error));
              finish(new Error(this.error));
              this.onChange();
            },
            onAutoplayBlocked: () => {
              if (this.disposed || generation !== this.generation) return;
              this.recoveringLocally = false;
              this.cancelRecoveryFade();
              recordPlaybackDiagnostic(
                "provider-autoplay-blocked",
                this.audioSnapshot(),
              );
              this.autoplayBlocked = true;
              this.transport = null;
              // Muted autoplay is browser-supported, not a permission bypass.
              // Try once, only for a visible player; never silently unmute later.
              if (
                !this.mutedAutoplayAttempted &&
                this.isVisible() &&
                this.player?.mute &&
                !this.audioSnapshot().muted
              ) {
                this.mutedAutoplayAttempted = true;
                this.setLocalAudio(this.localVolume, true);
                this.autoplayBlocked = false;
                this.gestureRecovered = true;
                // A blocked play can reset YouTube to UNSTARTED without another
                // CUED event. Retry the supported muted play now, not on a timer
                // or a readiness event that might never arrive.
                this.requestTransport(1);
              }
              this.onChange(true);
            },
          },
        });
        this.player = player;
        this.observer = new IntersectionObserver(
          (entries) => {
            if (generation !== this.generation || this.disposed) return;
            // Tab occlusion can produce a zero-intersection notification.
            // Do not turn a browser visibility transition into an app pause.
            // New play/autoplay attempts remain subject to the visible-player gate.
            if (document.visibilityState !== "visible") return;
            const wasVisible = this.visible;
            this.visible = Boolean(
              entries[0] &&
              entries[0].intersectionRatio > 0.5 &&
              document.visibilityState === "visible",
            );
            if (typeof this.host.getBoundingClientRect === "function")
              this.visible = this.isVisible();
            if (
              !this.visible &&
              this.apiReady &&
              this.player?.getPlayerState() === 1
            )
              this.requestTransport(2);
            if (this.visible !== wasVisible) this.onChange(true);
          },
          { threshold: [0, 0.5, 0.51, 1] },
        );
        this.observer.observe(this.host);
      } catch (error) {
        finish(
          error instanceof Error
            ? error
            : new Error("สร้างตัวเล่น YouTube ไม่สำเร็จ"),
        );
        if (generation === this.generation) this.clear();
      }
    });
    this.check(action);
  }
  async play(action: PlayerAction) {
    this.check(action);
    if (this.autoplayBlocked) {
      recordPlaybackDiagnostic("app-play-blocked", { reason: "autoplay" });
      throw new DOMException("แตะเล่นที่ตัวเล่น YouTube", "NotAllowedError");
    }
    if (!this.apiReady) return;
    if (document.visibilityState !== "visible") {
      recordPlaybackDiagnostic("app-play-blocked", { reason: "tab-hidden" });
      const error = new Error("เครื่องนี้ยังไม่เริ่มเพลง: รอให้กลับมาหน้าตัวเล่น");
      error.name = "PlayerTabHiddenError";
      throw error;
    }
    if (!this.isVisible()) {
      recordPlaybackDiagnostic("app-play-blocked", { reason: "offscreen" });
      const error = new Error(
        "เลื่อนกลับมาที่ตัวเล่น YouTube เพื่อเล่นต่อ ระบบหยุดเมื่อมองไม่เห็นตัวเล่น",
      );
      error.name = "PlayerNotVisibleError";
      throw error;
    }
    this.requestTransport(1);
  }
  async pause(action: PlayerAction) {
    this.check(action);
    this.cancelRecoveryFade();
    this.recoveringLocally = false;
    this.requestTransport(2);
  }
  async seek(position: number, action: PlayerAction, playing?: boolean) {
    this.check(action);
    if (!Number.isFinite(position) || position < 0)
      throw new Error("ตำแหน่ง YouTube ไม่ถูกต้อง");
    const shouldPlay = playing ?? this.player?.getPlayerState() === 1;
    // YouTube may emit PLAYING -> PAUSED while seeking/cueing the next
    // source. These are provider transitions, not a user's room pause.
    this.syncTransitionUntil = performance.now() + 1000;
    this.player?.seekTo(position, true);
    if (!shouldPlay) this.requestTransport(2);
  }
  async setPlaybackRate(_rate: number, action: PlayerAction) {
    this.check(action);
  }
  async unload(action: PlayerAction) {
    if (this.disposed || !action.isCurrent()) throw abortError();
    this.clear();
    this.error = "";
    this.onChange();
  }
  dispose() {
    this.disposed = true;
    this.clear();
  }
}
