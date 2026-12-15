import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearPlaybackDiagnostics,
  startPlaybackDiagnostics,
  stopPlaybackDiagnostics,
  recordPlaybackDiagnostic,
  playbackDiagnosticReport,
} from "@/lib/player/playback-diagnostics";

afterEach(() => {
  clearPlaybackDiagnostics();
  vi.unstubAllGlobals();
});
describe("opt-in local playback diagnostics", () => {
  it("records nothing before consent or after stopping", () => {
    vi.stubGlobal("document", { visibilityState: "visible" });
    recordPlaybackDiagnostic("provider-state", { state: 1 });
    expect(JSON.parse(playbackDiagnosticReport()).events).toEqual([]);
    startPlaybackDiagnostics();
    stopPlaybackDiagnostics();
    recordPlaybackDiagnostic("provider-state", { state: 1 });
    expect(JSON.parse(playbackDiagnosticReport()).events).toHaveLength(1);
  });
  it("distinguishes our hidden guard from provider autoplay rejection without URLs or account data", () => {
    vi.stubGlobal("document", { visibilityState: "hidden" });
    startPlaybackDiagnostics();
    recordPlaybackDiagnostic("app-play-blocked", { reason: "tab-hidden" });
    recordPlaybackDiagnostic("provider-autoplay-blocked", {
      muted: false,
      volume: 80,
    });
    recordPlaybackDiagnostic("sync", {
      status: "private error with password",
      volume: NaN,
      token: "private-token",
      title: "private-song",
    } as Parameters<typeof recordPlaybackDiagnostic>[1]);
    const report = playbackDiagnosticReport();
    expect(report).toContain("tab-hidden");
    expect(report).toContain("provider-autoplay-blocked");
    expect(report).not.toContain("private");
    expect(report).not.toContain("token");
    expect(report).not.toContain("NaN");
  });
  it("deduplicates idle repeats and bounds memory to the last 200 events", () => {
    vi.stubGlobal("document", { visibilityState: "visible" });
    startPlaybackDiagnostics();
    for (let i = 0; i < 100; i++)
      recordPlaybackDiagnostic("app-play-blocked", { reason: "offscreen" });
    expect(JSON.parse(playbackDiagnosticReport()).events).toHaveLength(2);
    for (let i = 0; i < 500; i++)
      recordPlaybackDiagnostic("provider-state", { state: i % 5 });
    expect(JSON.parse(playbackDiagnosticReport()).events).toHaveLength(200);
    clearPlaybackDiagnostics();
    expect(JSON.parse(playbackDiagnosticReport()).events).toEqual([]);
  });
});
