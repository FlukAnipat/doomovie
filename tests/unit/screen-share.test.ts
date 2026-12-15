import { describe, expect, it } from "vitest";
import {
  screenStatusSchema,
  screenDescriptionSchema,
  screenIceSchema,
  screenQualities,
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
  it("bounds video frame rates and bandwidth presets for a five-person room", () => {
    expect(screenQualities.smooth.bitrate).toBeLessThan(
      screenQualities.balanced.bitrate,
    );
    expect(screenQualities.high.frameRate).toBe(60);
    for (const quality of Object.values(screenQualities)) {
      expect(quality.width).toBeLessThanOrEqual(1920);
      expect(quality.bitrate).toBeLessThanOrEqual(8000000);
    }
  });
});
