import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { playbackStateSchema, sourceSchema } from "@/lib/player/state";
import { classify } from "@/lib/source/classify";

export const queueResultSchema = z.object({
  applied: z.boolean(),
  state: playbackStateSchema,
  queueRev: z
    .number()
    .int()
    .nonnegative()
    .max(Number.MAX_SAFE_INTEGER)
    .optional()
    .default(0),
  current: z
    .object({
      id: z.uuid(),
      addedBy: z.uuid().nullable(),
      addedName: z.string().min(1).max(80).nullable(),
    })
    .nullable()
    .optional()
    .default(null),
  items: z
    .array(
      z.object({
        id: z.uuid(),
        source: sourceSchema.refine(
          (value) =>
            value.provider === "youtube" &&
            /^[A-Za-z0-9_-]{11}$/.test(value.ref),
        ),
        startAt: z.number().finite().nonnegative(),
        addedBy: z.uuid().nullable().optional(),
        addedName: z.string().min(1).max(80).nullable().optional(),
      }),
    )
    .max(50),
});
export type QueueItem = z.infer<typeof queueResultSchema>["items"][number];
export type QueueCurrent = z.infer<typeof queueResultSchema>["current"];
export function queueSelection(url: string, title = "") {
  const result = classify(url);
  if (result.kind !== "youtube")
    throw new Error(
      result.kind === "invalid"
        ? result.reason
        : "คิวนี้รองรับลิงก์วิดีโอ YouTube เท่านั้น",
    );
  return {
    videoId: result.videoId,
    title: title.trim().slice(0, 120),
    startAt: result.startAt ?? 0,
  };
}
export const queueSetupMessage =
  "คิวยังไม่พร้อม ผู้ดูแลต้องติดตั้ง SQL 007 หลังจาก SQL 006 (ดู docs/youtube-queue.md)";
// Isolated RPC boundary for 006/007; generated database types remain untouched.
export async function queueRpc(
  client: SupabaseClient,
  name:
    | "room_queue"
    | "enqueue_room_youtube"
    | "advance_room_queue"
    | "remove_room_queue_item"
    | "dismiss_room_queue_current",
  args: Record<string, string | number | boolean>,
  signal: AbortSignal,
) {
  const result = await client.rpc(name, args).abortSignal(signal);
  if (signal.aborted) throw new DOMException("ยกเลิกแล้ว", "AbortError");
  if (result.error) {
    if (["PGRST202", "42883"].includes(result.error.code))
      throw new Error(queueSetupMessage);
    if (result.error.code === "42501") throw new Error("คุณไม่มีสิทธิ์จัดคิวในห้องนี้");
    if (result.error.code === "54000") throw new Error("คิวเต็มแล้ว สูงสุด 50 วิดีโอ");
    throw new Error("อัปเดตคิวไม่สำเร็จ กรุณาลองใหม่");
  }
  const parsed = queueResultSchema.safeParse(result.data);
  if (!parsed.success) throw new Error("ข้อมูลคิวจากเซิร์ฟเวอร์ไม่ถูกต้อง");
  return parsed.data;
}
