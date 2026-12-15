import { describe, expect, it } from "vitest";
import {
  screenStatusSchema,
  screenDescriptionSchema,
  screenIceSchema,
  screenCaptureQuality,
  screenCaptureOptions,
} from "@/lib/screen/contracts";
describe("screen sharing protocol", () => {
  it("requires authenticated session-shaped status and bounded signal batches", () => {
    expect(
      screenStatusSchema.safeParse({
        allowed: true,
        session: null,
        signals: [],
      }).success,
    ).toBe(true);
    expect(
      screenStatusSchema.safeParse({ session: null, signals: [] }).success,
    ).toBe(false);
    expect(
      screenStatusSchema.safeParse({
        allowed: true,
        session: { id: "spoof", owner: "admin" },
        signals: [],
      }).success,
    ).toBe(false);
  });
  it("rejects renegotiation types and oversized SDP/ICE", () => {
    expect(
      screenDescriptionSchema.safeParse({ type: "rollback", sdp: "fake" })
        .success,
    ).toBe(false);
    expect(
      screenDescriptionSchema.safeParse({
        type: "offer",
        sdp: "a".repeat(60001),
      }).success,
    ).toBe(false);
    expect(
      screenIceSchema.safeParse({ candidate: "a".repeat(8001) }).success,
    ).toBe(false);
    expect(
      screenIceSchema.safeParse({
        candidate: "candidate:local",
        sdpMLineIndex: 0,
        sdpMid: "0",
      }).success,
    ).toBe(true);
  });
  it("uses native capture resolution and a high-quality automatic encoder budget", () => {
    expect(screenCaptureOptions.video).not.toHaveProperty("width");
    expect(screenCaptureOptions.video).not.toHaveProperty("height");
    expect(screenCaptureOptions.video.frameRate).toEqual({
      ideal: 60,
      max: 60,
    });
    expect(screenCaptureOptions.audio).toBe(true);
    expect(screenCaptureQuality.bitrate).toBe(30000000);
  });
});
