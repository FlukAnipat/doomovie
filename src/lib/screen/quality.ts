import { screenCaptureQuality } from "./contracts";

/** A ceiling, not a constant bitrate or a promise of 4K delivery. */
export function screenVideoBitrate(settings: MediaTrackSettings) {
  const { width, height, frameRate } = settings;
  if (
    !width ||
    !height ||
    !frameRate ||
    ![width, height, frameRate].every(
      (value) => Number.isFinite(value) && value > 0,
    )
  )
    return screenCaptureQuality.bitrate;
  const budget =
    width * height * Math.min(frameRate, screenCaptureQuality.frameRate) * 0.1;
  return Math.round(
    Math.min(
      screenCaptureQuality.maxBitrate,
      Math.max(screenCaptureQuality.bitrate, budget),
    ),
  );
}

/** Prefer sharp source-sized frames over frame rate when resources are scarce.
 * Never rewrite SDP, force a codec, or fail the call over optional quality hints. */
export async function configureScreenSender(sender: RTCRtpSender) {
  if (sender.track?.kind !== "video") return false;
  try {
    const settings = sender.track.getSettings();
    const bitrate = screenVideoBitrate(settings);
    const tune = (parameters: RTCRtpSendParameters, preferDetail: boolean) => ({
      ...parameters,
      ...(preferDetail
        ? { degradationPreference: "maintain-resolution" as const }
        : {}),
      encodings: parameters.encodings.map((encoding) => ({
        ...encoding,
        maxBitrate: bitrate,
        maxFramerate: screenCaptureQuality.frameRate,
        scaleResolutionDownBy: 1,
        ...(preferDetail ? { priority: "high" as const } : {}),
      })),
    });
    const parameters = sender.getParameters();
    if (!parameters.encodings?.length) return false;
    try {
      await sender.setParameters(tune(parameters, true));
    } catch {
      // Safari/older browsers may reject optional preferences. Obtain a new
      // transaction ID before retrying the portable encoding limits.
      const fresh = sender.getParameters();
      if (!fresh.encodings?.length) return false;
      await sender.setParameters(tune(fresh, false));
    }
    return true;
  } catch {
    return false;
  }
}
