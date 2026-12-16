import type { PlayerAction, PlayerAdapter, Source } from "./types";
import type { Html5Adapter } from "./html5-adapter";
import type { YouTubeAdapter } from "./youtube-adapter";

/** One active provider at a time, so preview/offline/chat-only never leave media behind. */
export class RoomAdapter implements PlayerAdapter {
  readonly provider = "html5" as const;
  private active: PlayerAdapter | null = null;
  constructor(
    readonly html5: Html5Adapter,
    readonly youtube: YouTubeAdapter,
  ) {}
  supports(provider: Source["provider"]) {
    return provider === "html5" || provider === "youtube";
  }
  get capabilities() {
    return this.active?.capabilities ?? this.html5.capabilities;
  }
  get syncPolicy() {
    return this.active?.syncPolicy;
  }
  snapshot() {
    return (
      this.active?.snapshot() ?? {
        ready: false,
        playing: false,
        position: 0,
        duration: null,
        playbackRate: 1,
      }
    );
  }
  async load(source: Source, action: PlayerAction) {
    if (!action.isCurrent()) throw new DOMException("ยกเลิกแล้ว", "AbortError");
    if (!this.supports(source.provider)) throw new Error("ยังไม่รองรับแหล่งวิดีโอนี้");
    const next = source.provider === "youtube" ? this.youtube : this.html5;
    if (this.active && this.active !== next) await this.active.unload(action);
    if (!action.isCurrent()) return;
    this.active = next;
    await next.load(source, action);
  }
  async unload(action: PlayerAction) {
    if (!action.isCurrent()) throw new DOMException("ยกเลิกแล้ว", "AbortError");
    const previous = this.active;
    this.active = null;
    await previous?.unload(action);
  }
  async play(
    action: PlayerAction,
    start?: Parameters<PlayerAdapter["play"]>[1],
  ) {
    return this.active?.play(action, start);
  }
  async pause(action: PlayerAction) {
    await this.active?.pause(action);
  }
  async seek(position: number, action: PlayerAction, playing?: boolean) {
    await this.active?.seek(position, action, playing);
  }
  async setPlaybackRate(rate: number, action: PlayerAction) {
    await this.active?.setPlaybackRate(rate, action);
  }
  dispose() {
    this.html5.dispose();
    this.youtube.dispose();
    this.active = null;
  }
}
