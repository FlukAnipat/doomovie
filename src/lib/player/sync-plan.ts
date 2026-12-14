import type { PlayerCapabilities, PlayerSnapshot, SyncPolicy } from "./types";
import { projectedPosition, type PlaybackState } from "./state";

export type SyncOperation =
  | { type: "play" | "pause" }
  | { type: "seek"; position: number }
  | { type: "rate"; rate: number };
export type SyncPlan = {
  operations: SyncOperation[];
  drift: number;
  blocked: boolean;
};

/** Pure drift policy: deadband, bounded rate nudges, hard-seek with cooldown. */
export function planSync(
  state: PlaybackState,
  player: PlayerSnapshot,
  capabilities: PlayerCapabilities,
  serverNow: number,
  sinceSeekMs: number,
  policy?: SyncPolicy,
): SyncPlan {
  const operations: SyncOperation[] = [];
  const target = projectedPosition(state, serverNow, player.duration);
  const drift = target - player.position;
  let blocked = false;
  if (
    !player.ready ||
    !Number.isFinite(player.position) ||
    player.position < 0 ||
    !Number.isFinite(player.playbackRate) ||
    player.playbackRate <= 0 ||
    !Number.isFinite(serverNow)
  ) {
    return { operations, drift: 0, blocked: true };
  }
  const atEnd =
    player.duration !== null &&
    Number.isFinite(player.duration) &&
    player.duration > 0 &&
    target >= player.duration;
  // YouTube completion belongs to its actual ENDED event, not the room clock.
  // Pausing/seeking to duration here can suppress that event and strand the queue.
  if (
    state.source?.provider === "youtube" &&
    state.status === "playing" &&
    atEnd
  ) {
    if (!player.playing && !player.ended && player.position < player.duration!)
      operations.push({ type: "play" });
    return { operations, drift, blocked: false };
  }
  const playing = state.status === "playing" && !atEnd;
  if (!playing && player.playing) {
    if (capabilities.pause) operations.push({ type: "pause" });
    else blocked = true;
  }
  if (
    Math.abs(drift) >
    (playing
      ? (policy?.playingSeekThreshold ??
        (capabilities.playbackRate ? 1.5 : 0.5))
      : (policy?.pausedSeekThreshold ?? 0.1))
  ) {
    if (capabilities.seek && sinceSeekMs >= (policy?.seekCooldownMs ?? 1500))
      operations.push({ type: "seek", position: target });
    else if (!capabilities.seek) blocked = true;
  }
  const rate =
    playing &&
    player.playing &&
    Math.abs(drift) > 0.25 &&
    Math.abs(drift) <= 1.5
      ? drift > 0
        ? 1.03
        : 0.97
      : 1;
  if (capabilities.playbackRate && Math.abs(player.playbackRate - rate) > 0.001)
    operations.push({ type: "rate", rate });
  if (playing && !player.playing) {
    if (capabilities.play) operations.push({ type: "play" });
    else blocked = true;
  }
  return { operations, drift, blocked };
}
