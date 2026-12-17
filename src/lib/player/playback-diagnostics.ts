type Event =
  | "started"
  | "visibility"
  | "cue"
  | "provider-state"
  | "provider-error"
  | "provider-retry"
  | "provider-autoplay-blocked"
  | "app-play-blocked"
  | "transport"
  | "audio"
  | "sync"
  | "queue-completion";
type Details = {
  state?: number;
  position?: number;
  duration?: number;
  volume?: number;
  muted?: boolean;
  reused?: boolean;
  applied?: boolean;
  separateWindow?: boolean;
  playerVisible?: boolean;
  reason?: "tab-hidden" | "offscreen" | "autoplay";
  status?: string;
};
type Entry = Details & { at: string; event: Event; visibility: string };
let enabled = false;
let entries: Entry[] = [];
const previous = new Map<Event, string>();

/** Explicit local diagnostics only: no storage, network, URLs or account data. */
export function recordPlaybackDiagnostic(event: Event, details: Details = {}) {
  if (!enabled || typeof document === "undefined") return;
  const safe: Details = {};
  for (const key of ["state", "position", "duration", "volume"] as const) {
    const value = details[key];
    if (typeof value === "number" && Number.isFinite(value)) safe[key] = value;
  }
  for (const key of [
    "muted",
    "reused",
    "applied",
    "separateWindow",
    "playerVisible",
  ] as const)
    if (typeof details[key] === "boolean") safe[key] = details[key];
  if (
    details.reason &&
    ["tab-hidden", "offscreen", "autoplay"].includes(details.reason)
  )
    safe.reason = details.reason;
  // Only engine status tokens, never arbitrary errors or provider text.
  if (
    details.status &&
    /^(idle|loading|synced|limited|offline|chat-only|clock-pending|awaiting-gesture|awaiting-visible|starting|error)$/.test(
      details.status,
    )
  )
    safe.status = details.status;
  const data = { event, visibility: document.visibilityState, ...safe };
  const signature = JSON.stringify(data);
  if (signature === previous.get(event)) return;
  previous.set(event, signature);
  entries.push({ at: new Date().toISOString(), ...data });
  if (entries.length > 200) entries.shift();
}
export function startPlaybackDiagnostics() {
  entries = [];
  previous.clear();
  enabled = true;
  recordPlaybackDiagnostic("started");
}
export function stopPlaybackDiagnostics() {
  enabled = false;
}
export function clearPlaybackDiagnostics() {
  enabled = false;
  entries = [];
  previous.clear();
}
export function playbackDiagnosticReport() {
  return JSON.stringify({ version: 1, events: entries }, null, 2);
}
