import { describe, expect, it, vi } from "vitest";
import { calibrateClock, ServerClock } from "@/lib/player/server-clock";

describe("monotonic server clock", () => {
  it("requires three usable samples and projects epoch without the local wall clock", () => {
    let now = 100;
    const clock = new ServerClock(() => now);
    clock.add({ sentAt: 0, receivedAt: 20, serverAt: 1_000_010 });
    clock.add({ sentAt: 20, receivedAt: 40, serverAt: 1_000_030 });
    expect(clock.read()).toBeNull();
    clock.add({ sentAt: 40, receivedAt: 60, serverAt: 1_000_050 });
    expect(clock.read()).toEqual({ now: 1_000_100, uncertaintyMs: 10 });
    now = 2100;
    expect(clock.read()!.now).toBe(1_002_100);
    clock.reset();
    expect(clock.read()).toBeNull();
  });
  it("rejects backwards, future, nonfinite and over-two-second RTTs", () => {
    const clock = new ServerClock(() => 5000);
    for (const sample of [
      { sentAt: 20, receivedAt: 10, serverAt: 100 },
      { sentAt: 0, receivedAt: 6000, serverAt: 100 },
      { sentAt: 0, receivedAt: 2100, serverAt: 100 },
      { sentAt: 0, receivedAt: 10, serverAt: NaN },
      { sentAt: -1, receivedAt: 10, serverAt: 100 },
    ])
      expect(clock.add(sample)).toBe(false);
    expect(clock.read()).toBeNull();
  });
  it("uses the three lowest RTTs, rejects disagreement and expires stale samples", () => {
    let now = 1000;
    const clock = new ServerClock(() => now);
    for (let index = 0; index < 3; index++)
      clock.add({
        sentAt: index * 20,
        receivedAt: index * 20 + 10,
        serverAt: 1_000_000 + index * 20 + 5,
      });
    clock.add({ sentAt: 0, receivedAt: 900, serverAt: 2_000_000 });
    expect(clock.read()!.now).toBe(1_001_000);
    now = 122_000;
    expect(clock.read()).toBeNull();
    const bad = new ServerClock(() => 100);
    for (let index = 0; index < 3; index++)
      bad.add({ sentAt: 0, receivedAt: 10, serverAt: index * 2000 });
    expect(bad.read()).toBeNull();
  });
  it("takes only five samples, tolerates individual failures, and honors cancellation", async () => {
    let now = 0;
    const clock = new ServerClock(() => now);
    const fetch = vi.fn(async () => {
      now += 10;
      return new Date(1_000_000 + now - 5).toISOString();
    });
    const signal = new AbortController();
    expect(await calibrateClock(clock, fetch, signal.signal, () => now)).toBe(
      true,
    );
    expect(fetch).toHaveBeenCalledTimes(5);
    signal.abort();
    expect(await calibrateClock(clock, fetch, signal.signal, () => now)).toBe(
      false,
    );
    expect(fetch).toHaveBeenCalledTimes(5);
    const failing = vi.fn(async () => {
      throw new Error("network");
    });
    expect(
      await calibrateClock(
        new ServerClock(() => now),
        failing,
        new AbortController().signal,
        () => now,
      ),
    ).toBe(false);
    expect(failing).toHaveBeenCalledTimes(5);
  });
});
