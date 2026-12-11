export type ClockSample = {
  sentAt: number;
  receivedAt: number;
  serverAt: number;
};
export type ClockReading = { now: number; uncertaintyMs: number };

/** Maps monotonic performance time to server epoch; independent of Date.now jumps. */
export class ServerClock {
  private samples: ClockSample[] = [];
  constructor(private monotonicNow: () => number = () => performance.now()) {}

  add(sample: ClockSample): boolean {
    const { sentAt, receivedAt, serverAt } = sample;
    const now = this.monotonicNow();
    if (
      ![sentAt, receivedAt, serverAt, now].every(Number.isFinite) ||
      receivedAt < sentAt ||
      receivedAt > now ||
      sentAt < 0 ||
      serverAt < 0 ||
      serverAt > Number.MAX_SAFE_INTEGER ||
      receivedAt - sentAt > 2000
    )
      return false;
    this.samples = [
      ...this.samples.filter((item) => now - item.receivedAt <= 120_000),
      { ...sample },
    ].slice(-15);
    return true;
  }

  read(): ClockReading | null {
    const now = this.monotonicNow();
    const best = this.samples
      .filter(
        (sample) =>
          now >= sample.receivedAt && now - sample.receivedAt <= 120_000,
      )
      .sort((a, b) => a.receivedAt - a.sentAt - (b.receivedAt - b.sentAt))
      .slice(0, 3);
    if (best.length < 3) return null;
    const offsets = best
      .map(
        (sample) => sample.serverAt - (sample.sentAt + sample.receivedAt) / 2,
      )
      .sort((a, b) => a - b);
    const offset = offsets[1]!;
    const spread = offsets[2]! - offsets[0]!;
    if (spread > 1000) return null;
    return {
      now: now + offset,
      uncertaintyMs:
        Math.max(
          ...best.map((sample) => (sample.receivedAt - sample.sentAt) / 2),
        ) +
        spread / 2,
    };
  }

  reset() {
    this.samples = [];
  }
}

/** Caller owns scheduling (on join/reconnect and at most once/minute), not the clock. */
export async function calibrateClock(
  clock: ServerClock,
  fetchServerTime: (signal: AbortSignal) => Promise<string>,
  signal: AbortSignal,
  monotonicNow: () => number = () => performance.now(),
): Promise<boolean> {
  for (let index = 0; index < 5; index++) {
    if (signal.aborted) return false;
    const sentAt = monotonicNow();
    try {
      const value = await fetchServerTime(
        AbortSignal.any([signal, AbortSignal.timeout(2500)]),
      );
      if (signal.aborted) return false;
      clock.add({
        sentAt,
        receivedAt: monotonicNow(),
        serverAt: Date.parse(value),
      });
    } catch {
      if (signal.aborted) return false;
    }
  }
  return clock.read() !== null;
}
