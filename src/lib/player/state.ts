import { z } from "zod";

const safeNumber = z
  .number()
  .finite()
  .nonnegative()
  .max(Number.MAX_SAFE_INTEGER);
/** Structural boundary only. Provider URL policy/normalization belongs to Step 9. */
export const sourceSchema = z
  .object({
    provider: z.enum(["html5", "youtube", "external"]),
    ref: z.string().min(1).max(2048),
    title: z.string().min(1).max(120).optional(),
  })
  .strict();
export const playbackStateSchema = z
  .object({
    source: sourceSchema.nullable(),
    status: z.enum(["playing", "paused"]),
    position: safeNumber,
    anchorAt: safeNumber.int(),
    rev: safeNumber.int(),
    by: z.uuid(),
  })
  .strict()
  .refine(
    (state) =>
      state.status === "paused" ||
      (state.source !== null && state.source.provider !== "external"),
  );
export type PlaybackState = z.infer<typeof playbackStateSchema>;
export const playbackResultSchema = z
  .object({
    applied: z.boolean(),
    state: playbackStateSchema,
  })
  .strict();

export function sameSource(
  a: PlaybackState["source"],
  b: PlaybackState["source"],
) {
  return a?.provider === b?.provider && a?.ref === b?.ref;
}

/** Positions are seconds; anchorAt and serverNow are epoch milliseconds. */
export function projectedPosition(
  state: PlaybackState,
  serverNow: number,
  duration: number | null,
): number {
  const elapsed =
    state.status === "playing"
      ? Math.max(0, serverNow - state.anchorAt) / 1000
      : 0;
  const position = Math.min(Number.MAX_SAFE_INTEGER, state.position + elapsed);
  return duration !== null && Number.isFinite(duration) && duration >= 0
    ? Math.min(position, duration)
    : position;
}
