import type { PlayerAction, PlayerAdapter, Source } from "./types";
import type { ResolvedVideo } from "./html5-source";

function cancelled() {
  return new DOMException("ยกเลิกการโหลด", "AbortError");
}
function raceAbort<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(cancelled());
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(cancelled());
    signal.addEventListener("abort", abort, { once: true });
    work
      .then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", abort));
  });
}
export function mediaErrorMessage(error: MediaError | null): string {
  switch (error?.code) {
    case 2:
      return "โหลดวิดีโอไม่สำเร็จ ตรวจสอบเครือข่ายหรือสิทธิ์เข้าถึงลิงก์";
    case 3:
      return "เบราว์เซอร์ถอดรหัสวิดีโอนี้ไม่ได้ ลองใช้ไฟล์ MP4/WebM รูปแบบอื่น";
    case 4:
      return "ไม่รองรับไฟล์นี้ หรือลิงก์ไม่ใช่วิดีโอที่เข้าถึงได้โดยตรง";
    default:
      return "เปิดวิดีโอไม่สำเร็จ คุณยังคุยในแชทได้";
  }
}

export class Html5Adapter implements PlayerAdapter {
  readonly provider = "html5" as const;
  readonly capabilities = {
    play: true,
    pause: true,
    seek: true,
    playbackRate: true,
  };
  private disposed = new AbortController();
  private renewal: ReturnType<typeof setTimeout> | undefined;
  private generation = 0;
  constructor(
    private video: HTMLVideoElement,
    private resolve: (
      source: Source,
      signal: AbortSignal,
    ) => Promise<ResolvedVideo>,
    private renew: () => void = () => {},
  ) {}
  snapshot() {
    return {
      ready: this.video.readyState >= 3 && !this.video.error,
      playing: !this.video.paused && !this.video.ended,
      position: Number.isFinite(this.video.currentTime)
        ? this.video.currentTime
        : 0,
      duration: Number.isFinite(this.video.duration)
        ? this.video.duration
        : null,
      playbackRate: this.video.playbackRate,
    };
  }
  private check(action: PlayerAction) {
    if (this.disposed.signal.aborted || !action.isCurrent()) throw cancelled();
  }
  async load(source: Source, action: PlayerAction) {
    this.check(action);
    this.video.pause();
    const signal = AbortSignal.any([action.signal, this.disposed.signal]);
    const resolving = AbortSignal.any([signal, AbortSignal.timeout(10_000)]);
    const resolved = await raceAbort(
      this.resolve(source, resolving),
      resolving,
    );
    this.check(action);
    if (resolved.mime && !this.video.canPlayType(resolved.mime))
      throw new Error("เบราว์เซอร์นี้ไม่รองรับวิดีโอชนิดนี้");
    this.generation++;
    clearTimeout(this.renewal);
    this.video.pause();
    this.video.playbackRate = 1;
    await new Promise<void>((resolve, reject) => {
      const finish = (error?: Error) => {
        clearTimeout(timer);
        for (const event of ["loadedmetadata", "canplay"])
          this.video.removeEventListener(event, ready);
        this.video.removeEventListener("error", failed);
        signal.removeEventListener("abort", abort);
        if (error) reject(error);
        else resolve();
      };
      const ready = () => {
        if (this.video.readyState >= 3) finish();
      };
      const failed = () =>
        finish(new Error(mediaErrorMessage(this.video.error)));
      const abort = () => {
        this.video.pause();
        finish(cancelled());
      };
      const timer = setTimeout(
        () => finish(new Error("โหลดวิดีโอนานเกินไป กรุณาลองใหม่")),
        15_000,
      );
      this.video.addEventListener("loadedmetadata", ready);
      this.video.addEventListener("canplay", ready);
      this.video.addEventListener("error", failed);
      signal.addEventListener("abort", abort, { once: true });
      this.video.src = resolved.url;
      this.video.load();
      ready();
    });
    this.check(action);
    if (resolved.refreshAfterMs)
      this.renewal = setTimeout(() => {
        if (!this.disposed.signal.aborted) this.renew();
      }, resolved.refreshAfterMs);
  }
  async play(action: PlayerAction) {
    this.check(action);
    const generation = this.generation;
    const signal = AbortSignal.any([action.signal, this.disposed.signal]);
    const abort = () => {
      if (generation === this.generation) this.video.pause();
    };
    signal.addEventListener("abort", abort, { once: true });
    try {
      const work = this.video.play().then(() => {
        if (
          (!action.isCurrent() || this.disposed.signal.aborted) &&
          generation === this.generation
        )
          this.video.pause();
      });
      await raceAbort(work, signal);
      this.check(action);
    } finally {
      signal.removeEventListener("abort", abort);
    }
  }
  async pause(action: PlayerAction) {
    this.check(action);
    this.video.pause();
  }
  async seek(position: number, action: PlayerAction) {
    this.check(action);
    if (!Number.isFinite(position) || position < 0)
      throw new Error("ตำแหน่งวิดีโอไม่ถูกต้อง");
    this.video.currentTime = Number.isFinite(this.video.duration)
      ? Math.min(position, this.video.duration)
      : position;
  }
  async setPlaybackRate(rate: number, action: PlayerAction) {
    this.check(action);
    if (!Number.isFinite(rate) || rate < 0.5 || rate > 2)
      throw new Error("ความเร็ววิดีโอไม่ถูกต้อง");
    this.video.playbackRate = rate;
  }
  async unload(action: PlayerAction) {
    this.check(action);
    this.reset();
  }
  private reset() {
    this.generation++;
    clearTimeout(this.renewal);
    this.video.pause();
    this.video.removeAttribute("src");
    this.video.load();
  }
  dispose() {
    this.disposed.abort();
    this.reset();
  }
}
