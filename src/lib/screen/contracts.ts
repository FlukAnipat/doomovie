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
export const screenQualities = {
  balanced: {
    label: "คมชัด 1080p / 30 เฟรม",
    width: 1920,
    height: 1080,
    frameRate: 30,
    bitrate: 5000000,
  },
  smooth: {
    label: "ลื่นขึ้น 720p / 30 เฟรม",
    width: 1280,
    height: 720,
    frameRate: 30,
    bitrate: 2500000,
  },
  high: {
    label: "เคลื่อนไหว 1080p / 60 เฟรม",
    width: 1920,
    height: 1080,
    frameRate: 60,
    bitrate: 8000000,
  },
} as const;
