import { z } from "zod";
export const screenStatusSchema = z.object({
  allowed: z.boolean(),
  members: z.array(z.uuid()).max(5).optional(),
  session: z.object({ id: z.uuid(), owner: z.uuid() }).nullable(),
  signals: z
    .array(
      z.object({
        id: z.number().int().nonnegative(),
        sender: z.uuid(),
        kind: z.enum(["ready", "offer", "answer", "ice"]),
        payload: z.record(z.string(), z.unknown()),
      }),
    )
    .max(100),
});
export const screenDescriptionSchema = z.object({
  type: z.enum(["offer", "answer"]),
  sdp: z.string().min(1).max(60000),
});
export const screenIceSchema = z.object({
  candidate: z.string().max(8000),
  sdpMid: z.string().max(256).nullable().optional(),
  sdpMLineIndex: z.number().int().min(0).max(64).nullable().optional(),
  usernameFragment: z.string().max(256).nullable().optional(),
});
// Keep the capture surface's native dimensions rather than forcing 720p/1080p.
// The encoder still adapts to the actual CPU/network; these are ceilings, not
// a promise that every source or connection delivers sixty frames per second.
export const screenCaptureQuality = {
  frameRate: 60,
  bitrate: 30000000,
  maxBitrate: 50000000,
} as const;
export const screenCaptureOptions = {
  video: {
    frameRate: {
      ideal: screenCaptureQuality.frameRate,
      max: screenCaptureQuality.frameRate,
    },
  },
  audio: true,
} satisfies DisplayMediaStreamOptions;
