import { describe, expect, it, vi } from "vitest";
import {
  configureScreenSender,
  screenVideoBitrate,
} from "@/lib/screen/quality";

function sender(settings: MediaTrackSettings = {}) {
  const getParameters = vi.fn(() => ({
    transactionId: "fresh",
    encodings: [{ active: true }],
    codecs: [],
    headerExtensions: [],
    rtcp: {},
  }));
  const setParameters = vi.fn<
    (parameters: RTCRtpSendParameters) => Promise<void>
  >(async () => {});
  const value = {
    track: { kind: "video", getSettings: () => settings },
    getParameters,
    setParameters,
  };
  return {
    value: value as unknown as RTCRtpSender,
    getParameters,
    setParameters,
  };
}
describe("automatic screen image quality", () => {
  it("keeps native resolution and prioritizes clarity without forcing a codec", async () => {
    const h = sender({ width: 3840, height: 2160, frameRate: 60 });
    expect(await configureScreenSender(h.value)).toBe(true);
    const parameters = h.setParameters.mock.calls[0]![0];
    expect(parameters.degradationPreference).toBe("maintain-resolution");
    expect(parameters.encodings[0]).toEqual({
      active: true,
      maxBitrate: 49766400,
      maxFramerate: 60,
      scaleResolutionDownBy: 1,
      priority: "high",
    });
    expect(parameters.codecs).toEqual([]);
  });
  it("bounds bandwidth and keeps the existing budget for unknown or small sources", () => {
    expect(screenVideoBitrate({})).toBe(30000000);
    expect(
      screenVideoBitrate({ width: 1920, height: 1080, frameRate: 60 }),
    ).toBe(30000000);
    expect(
      screenVideoBitrate({ width: 7680, height: 4320, frameRate: 120 }),
    ).toBe(50000000);
    expect(
      screenVideoBitrate({ width: Infinity, height: 2160, frameRate: 60 }),
    ).toBe(30000000);
    expect(screenVideoBitrate({ width: -1, height: 2160, frameRate: 60 })).toBe(
      30000000,
    );
  });
  it("retries portable settings with fresh parameters when optional hints are rejected", async () => {
    const h = sender();
    h.setParameters.mockRejectedValueOnce(new Error("unsupported preference"));
    expect(await configureScreenSender(h.value)).toBe(true);
    expect(h.getParameters).toHaveBeenCalledTimes(2);
    expect(h.setParameters.mock.calls[1]![0]).not.toHaveProperty(
      "degradationPreference",
    );
    expect(h.setParameters.mock.calls[1]![0].encodings[0]).not.toHaveProperty(
      "priority",
    );
  });
  it("never tears down delivery when the browser rejects all quality settings", async () => {
    const h = sender();
    h.setParameters.mockRejectedValue(new Error("unsupported"));
    expect(await configureScreenSender(h.value)).toBe(false);
  });
  it("leaves audio and pre-negotiation senders alone", async () => {
    const h = sender();
    h.getParameters.mockReturnValueOnce({
      transactionId: "empty",
      encodings: [],
      codecs: [],
      headerExtensions: [],
      rtcp: {},
    });
    expect(await configureScreenSender(h.value)).toBe(false);
    expect(
      await configureScreenSender({
        track: { kind: "audio" },
      } as unknown as RTCRtpSender),
    ).toBe(false);
    expect(h.setParameters).not.toHaveBeenCalled();
  });
});
