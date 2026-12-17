export type Source = {
  provider: "html5" | "youtube" | "external";
  ref: string;
  title?: string;
};

export type PlayerCapabilities = Readonly<{
  play: boolean;
  pause: boolean;
  seek: boolean;
  playbackRate: boolean;
}>;

export type PlayerSnapshot = {
  ready: boolean;
  playing: boolean;
  position: number;
  duration: number | null;
  playbackRate: number;
  ended?: boolean;
};
export type SyncPolicy = Readonly<{
  playingSeekThreshold: number;
  pausedSeekThreshold: number;
  seekCooldownMs: number;
}>;

/** Adapters must cancel queued work and recheck isCurrent before touching media. */
export type PlayerAction = {
  token: number;
  signal: AbortSignal;
  isCurrent: () => boolean;
  /** Optional room-clock position for an approved, playing queue transition. */
  startOnLoad?: number;
};

export interface PlayerAdapter {
  readonly provider: "html5" | "youtube";
  supports?: (provider: Source["provider"]) => boolean;
  readonly capabilities: PlayerCapabilities;
  readonly syncPolicy?: SyncPolicy | undefined;
  snapshot: () => PlayerSnapshot;
  load: (source: Source, action: PlayerAction) => Promise<void>;
  unload: (action: PlayerAction) => Promise<void>;
  play: (
    action: PlayerAction,
    start?: { videoId: string; startSeconds: number },
  ) => Promise<void | "positioned">;
  pause: (action: PlayerAction) => Promise<void>;
  seek: (
    position: number,
    action: PlayerAction,
    playing?: boolean,
  ) => Promise<void>;
  setPlaybackRate: (rate: number, action: PlayerAction) => Promise<void>;
}
