import { z } from "zod";

export const screenIceConfigSchema = z.object({
  iceServers: z
    .array(
      z.object({
        urls: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]),
        username: z.string().optional(),
        credential: z.string().optional(),
      }),
    )
    .min(1)
    .max(8),
  relayConfigured: z.boolean(),
});
export type ScreenIceConfig = z.infer<typeof screenIceConfigSchema>;
export const directScreenIce: ScreenIceConfig = {
  iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
  relayConfigured: false,
};
