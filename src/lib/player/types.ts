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
};

/** Adapters must cancel queued work and recheck isCurrent before touching media. */
export type PlayerAction = {
  token: number;
  signal: AbortSignal;
  isCurrent: () => boolean;
};

export interface PlayerAdapter {
  readonly provider: "html5" | "youtube";
  supports?: (provider: Source["provider"]) => boolean;
  readonly capabilities: PlayerCapabilities;
  snapshot: () => PlayerSnapshot;
  load: (source: Source, action: PlayerAction) => Promise<void>;
  unload: (action: PlayerAction) => Promise<void>;
  play: (action: PlayerAction) => Promise<void>;
  pause: (action: PlayerAction) => Promise<void>;
  seek: (position: number, action: PlayerAction) => Promise<void>;
  setPlaybackRate: (rate: number, action: PlayerAction) => Promise<void>;
}
