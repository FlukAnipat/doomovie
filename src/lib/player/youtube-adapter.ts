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
function newProgress(videoId: string) {
  return {
    videoId,
    position: 0,
    duration: 0,
    retryPosition: -Infinity,
    retries: 0,
  };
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
  private directStart: { videoId: string; startSeconds: number } | null = null;
  private progress = newProgress("");
  private error = "";
  private autoplayBlocked = false;
  private mutedAutoplayAttempted = false;
  private playedWithSound = false;
  private gestureRecovered = false;
  private recoveringLocally = false;
  private transport: { state: 1 | 2; at: number } | null = null;
  private playAttemptToken: number | null = null;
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
      providerError?: number,
    ) => void = () => {},
    private apiLoader: (doc: Document) => Promise<YouTubeApi> = loadYouTubeApi,
  ) {}

  /** Switching documents requires a new official iframe, never a second player. */
  setHost(host: HTMLElement) {
    if (this.disposed || host === this.host) return false;
    this.clear();
    this.host = host;
    return true;
  }
  private get playerDocument() {
    return this.host.ownerDocument ?? document;
  }
  private readonly handleVisibility = () => {
    if (this.playerDocument.visibilityState === "visible") {
      if (this.player?.getPlayerState() !== 3) this.playAttemptToken = null;
      this.onChange(true);
    }
  };
  snapshot() {
    const player = this.apiReady ? this.player : null;
    const state = player?.getPlayerState() ?? -1;
    const resuming =
      this.directStart && this.progress.retries > 0 && state !== 1;
    // YouTube briefly reports 0/0 while reloading the same video. Keep the
    // last confirmed playhead on the dock until the recovery is acknowledged.
    const duration = resuming
      ? this.progress.duration
      : (player?.getDuration() ?? 0);
    const position = resuming
      ? this.progress.position
      : Math.max(0, player?.getCurrentTime() ?? 0);
    if (
      state === 1 &&
      !this.pendingCue &&
      !this.error &&
      position > 0 &&
      Number.isFinite(position)
    ) {
      this.progress.position = position;
      if (duration > 0 && Number.isFinite(duration))
        this.progress.duration = duration;
    }
    return {
      ready: Boolean(
        player &&
        !this.pendingCue &&
        !this.error &&
        ([0, 1, 2, 5].includes(state) || (state === -1 && this.cued)),
      ),
      playing: state === 1,
      position,
      duration: duration > 0 && Number.isFinite(duration) ? duration : null,
      playbackRate: player?.getPlaybackRate() ?? 1,
      // The widget can still report the previous video's ENDED state while
      // the next load is buffering, or if the browser blocks that load.
      ended: state === 0 && !this.directStart && !this.pendingCue,
    };
  }
  failure() {
    return this.error;
  }
  lastPlayedPosition(videoId: string) {
    return this.progress.videoId === videoId ? this.progress.position : 0;
  }
  /** A mid-stream HTML5 failure can reset the widget clock to zero. Only the
   * room controller can request recovery for the still-playing approved source. */
  retryMediaError(videoId: string) {
    const progress = this.progress;
    const now = performance.now();
    if (
      this.disposed ||
      !this.error ||
      !this.apiReady ||
      !this.player?.loadVideoById ||
      this.pendingCue ||
      this.pendingCancel ||
      this.autoplayBlocked ||
      progress.videoId !== videoId ||
      progress.position <= 0 ||
      progress.retries >= 3 ||
      // Another failure at the same spot needs a manual retry, not a loop.
      progress.position - progress.retryPosition < 8 ||
      this.player.getPlayerState() === 0 ||
      !this.isVisible()
    )
      return false;

    const failure = this.error;
    this.error = "";
    progress.retryPosition = progress.position;
    progress.retries++;
    this.recoveringLocally = true;
    this.transport = { state: 1, at: now };
    this.directStart = { videoId, startSeconds: progress.position };
    recordPlaybackDiagnostic("provider-retry", { position: progress.position });
    try {
      this.player.loadVideoById(this.directStart);
      return true;
    } catch {
      this.error = failure;
      this.directStart = null;
      this.transport = null;
      this.recoveringLocally = false;
      return false;
    }
  }
  audioSnapshot() {
    const volume = this.apiReady ? this.player?.getVolume?.() : undefined;
    const muted = this.apiReady ? this.player?.isMuted?.() : undefined;
    if (volume !== undefined && Number.isFinite(volume))
      this.localVolume = Math.max(0, Math.min(100, volume));
    if (muted !== undefined) this.localMuted = muted;
    if (
      !this.localMuted &&
      this.localVolume > 0 &&
      this.apiReady &&
      this.player?.getPlayerState() === 1
    )
      this.playedWithSound = true;
    return { volume: this.localVolume, muted: this.localMuted };
  }
  private isVisible() {
    const doc = this.playerDocument;
    if (doc.visibilityState !== "visible") return false;
    if (doc !== document && (!this.host.isConnected || !doc.defaultView))
      return false;
    const view = doc.defaultView ?? window;
    if (view.closed) return false;
    // React can reveal/resize the host between observer delivery and play().
    // Recheck real clipping, not a stale offscreen entry; never spoof visibility.
    if (typeof this.host.getBoundingClientRect !== "function")
      return this.visible;
    const rect = this.host.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    if (doc !== document && (rect.width < 200 || rect.height < 200))
      return false;
    let left = Math.max(0, rect.left);
    let right = Math.min(view.innerWidth, rect.right);
    let top = Math.max(0, rect.top);
    let bottom = Math.min(view.innerHeight, rect.bottom);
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
      // Preparing local recovery must not turn the volume to zero before the
      // provider has actually started. Preserve both native volume and mute.
      if (this.player?.getPlayerState() !== 3) this.playAttemptToken = null;
    }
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
    this.directStart = null;
    this.observer?.disconnect();
    this.observer = null;
    if (this.playerDocument !== document)
      this.playerDocument.removeEventListener(
        "visibilitychange",
        this.handleVisibility,
      );
    const player = this.player;
    this.player = null;
    try {
      player?.destroy();
    } catch {
      // A user-closed document may already have discarded the provider.
    } finally {
      this.host.replaceChildren();
    }
    this.visible = false;
    this.apiReady = false;
    this.cued = false;
    this.transport = null;
    this.playAttemptToken = null;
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
    this.progress = newProgress(source.ref);
    if (
      this.player &&
      this.apiReady &&
      !this.error &&
      !this.pendingCancel &&
      !this.pendingCue
    ) {
      // Keep the official iframe, its local audio settings and fullscreen session.
      this.audioSnapshot();
      this.cued = false;
      this.directStart = null;
      this.transport = null;
      this.playAttemptToken = null;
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
          // Only after a real ENDED and a server-confirmed successor, start
          // in one provider call instead of waiting for a CUED round trip.
          if (
            action.startOnLoad !== undefined &&
            player.loadVideoById &&
            player.getPlayerState() === 0 &&
            this.isVisible()
          ) {
            this.playAttemptToken = action.token;
            this.transport = { state: 1, at: performance.now() };
            recordPlaybackDiagnostic("transport", { state: 1 });
            this.directStart = {
              videoId: source.ref,
              startSeconds: action.startOnLoad,
            };
            player.loadVideoById(this.directStart);
          } else player.cueVideoById({ videoId: source.ref });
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
      this.apiLoader(this.playerDocument)
        .then(resolve, reject)
        .finally(() => {
          action.signal.removeEventListener("abort", abort);
          if (this.pendingCancel === abort) this.pendingCancel = null;
        });
    });
    if (!current()) throw abortError();
    const doc = this.playerDocument;
    const mount = doc.createElement("div");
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
              const visible = this.isVisible();
              recordPlaybackDiagnostic("provider-state", {
                state: event.data,
                separateWindow: doc !== document,
                playerVisible: visible,
                position: this.player?.getCurrentTime() ?? 0,
                duration: this.player?.getDuration() ?? 0,
                ...audio,
              });
              const previousStable = this.lastStableState;
              if (event.data === 1 || event.data === 5) this.directStart = null;
              if (event.data === 1 || event.data === 2 || event.data === 5)
                this.lastStableState = event.data;
              if (
                event.data === 5 ||
                (this.pendingCue &&
                  this.transport?.state === 1 &&
                  (event.data === 3 || event.data === 1))
              ) {
                this.cued = true;
                this.pendingCue?.();
              }
              if (event.data === 1) {
                this.gestureRecovered ||= this.autoplayBlocked;
                this.autoplayBlocked = false;
                // Resizing while buffering can finish after the intersection
                // event. A too-small window must not become an audio-only player.
                if (
                  doc !== document &&
                  doc.visibilityState === "visible" &&
                  !visible
                ) {
                  this.requestTransport(2);
                  return;
                }
              }
              const appIssued =
                this.transport !== null || this.recoveringLocally;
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
                visible &&
                ((event.data === 2 && previousStable === 1) ||
                  (event.data === 1 &&
                    (previousStable === 2 || previousStable === 5)))
                  ? event.data === 1
                    ? "playing"
                    : event.data === 2
                      ? "paused"
                      : undefined
                  : undefined;
              if (nativeStatus) {
                this.playAttemptToken = null;
                this.onChange(true, nativeStatus);
              } else this.onChange(event.data === 1 || event.data === 2);
            },
            onError: (event) => {
              if (this.disposed || generation !== this.generation) return;
              this.recoveringLocally = false;
              recordPlaybackDiagnostic("provider-error", {
                state: event.data,
                position: this.progress.position,
              });
              this.error = youtubeError(event.data);
              this.pendingCue?.(new Error(this.error));
              finish(new Error(this.error));
              this.onChange(false, undefined, event.data);
            },
            onAutoplayBlocked: () => {
              if (this.disposed || generation !== this.generation) return;
              this.recoveringLocally = false;
              recordPlaybackDiagnostic(
                "provider-autoplay-blocked",
                this.audioSnapshot(),
              );
              this.autoplayBlocked = true;
              if (this.directStart && this.player?.getPlayerState() === 0) {
                // A click on the stale widget would replay the previous song.
                // Prime the approved successor and wait for its own gesture.
                this.transport = null;
                this.player.cueVideoById(this.directStart);
                this.onChange(true);
                return;
              }
              if (this.pendingCue && this.transport?.state === 1) {
                // A direct load may be blocked before BUFFERING or PLAYING.
                this.cued = true;
                this.pendingCue();
              }
              this.transport = null;
              // A first visit can use the in-page muted fallback, but never
              // silently mute an audible session on a subsequent song.
              if (
                doc === document &&
                !this.playedWithSound &&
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
        if (doc !== document)
          doc.addEventListener("visibilitychange", this.handleVisibility);
        const Observer =
          doc.defaultView?.IntersectionObserver ?? IntersectionObserver;
        this.observer = new Observer(
          (entries) => {
            if (generation !== this.generation || this.disposed) return;
            // Tab occlusion can produce a zero-intersection notification.
            // Do not turn a browser visibility transition into an app pause.
            // New play/autoplay attempts remain subject to the visible-player gate.
            if (doc.visibilityState !== "visible") return;
            const wasVisible = this.visible;
            this.visible = Boolean(
              entries[0] && entries[0].intersectionRatio > 0.5,
            );
            if (typeof this.host.getBoundingClientRect === "function")
              this.visible = this.isVisible();
            if (
              !this.visible &&
              this.apiReady &&
              this.player?.getPlayerState() === 1
            )
              this.requestTransport(2);
            if (this.visible !== wasVisible) {
              if (this.visible) this.playAttemptToken = null;
              this.onChange(true);
            }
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
  async play(
    action: PlayerAction,
    start?: Parameters<PlayerAdapter["play"]>[1],
  ) {
    this.check(action);
    if (this.autoplayBlocked) {
      recordPlaybackDiagnostic("app-play-blocked", { reason: "autoplay" });
      throw new DOMException("แตะเล่นที่ตัวเล่น YouTube", "NotAllowedError");
    }
    if (!this.apiReady) return;
    if (this.playerDocument.visibilityState !== "visible") {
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
    if (this.player?.getPlayerState() === 1) return;
    if (this.playAttemptToken === action.token) return;
    this.playAttemptToken = action.token;
    // A newly cued song can be minutes behind after a tab switch. Start
    // directly at the room clock rather than sounding the intro before seek.
    if (
      start &&
      this.player?.loadVideoById &&
      this.player.getPlayerState() === 5
    ) {
      this.transport = { state: 1, at: performance.now() };
      recordPlaybackDiagnostic("transport", { state: 1 });
      this.player.loadVideoById(start);
      return "positioned" as const;
    }
    // One request for this canonical action; ticks observe provider events
    // instead of repeatedly restarting a buffering/unstarted widget.
    if (this.transport?.state === 1) this.transport = null;
    this.requestTransport(1);
  }
  async pause(action: PlayerAction) {
    this.check(action);
    this.recoveringLocally = false;
    this.playAttemptToken = null;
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
