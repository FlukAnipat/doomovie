import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/lib/supabase/database.types";
import { playbackResultSchema } from "@/lib/player/state";

const commandSchema = z
  .object({
    roomId: z.uuid(),
    expectedRev: z
      .number()
      .int()
      .min(0)
      .max(Number.MAX_SAFE_INTEGER - 1),
    status: z.enum(["playing", "paused"]),
    position: z.number().finite().min(0).max(Number.MAX_SAFE_INTEGER),
  })
  .strict();

/** No optimistic state or automatic retry: CAS conflicts return the canonical winner. */
export async function commitPlayback(
  client: SupabaseClient<Database>,
  input: z.infer<typeof commandSchema>,
  signal: AbortSignal,
) {
  const command = commandSchema.parse(input);
  if (signal.aborted) throw new Error("ยกเลิกคำสั่งแล้ว");
  const result = await client
    .rpc("update_playback", {
      p_room_id: command.roomId,
      p_expected_rev: command.expectedRev,
      p_status: command.status,
      p_position: command.position,
    })
    .abortSignal(signal);
  if (signal.aborted) throw new Error("ยกเลิกคำสั่งแล้ว");
  if (result.error)
    throw new Error(
      result.error.code === "42501"
        ? "คุณไม่มีสิทธิ์ควบคุมห้องนี้"
        : "ส่งคำสั่งเล่นวิดีโอไม่สำเร็จ กรุณาโหลดสถานะล่าสุด",
    );
  const parsed = playbackResultSchema.safeParse(result.data);
  if (!parsed.success) throw new Error("สถานะวิดีโอจากเซิร์ฟเวอร์ไม่ถูกต้อง");
  return parsed.data;
}

/** Used by future adapter lifecycle, not invoked by the Step 6 UI. */
export async function fetchServerTime(
  client: SupabaseClient<Database>,
  signal: AbortSignal,
): Promise<string> {
  const result = await client.rpc("server_time").abortSignal(signal);
  if (result.error || !result.data || signal.aborted)
    throw new Error("อ่านเวลาเซิร์ฟเวอร์ไม่สำเร็จ");
  return result.data;
}
