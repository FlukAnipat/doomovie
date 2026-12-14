import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getBrowserClient } from "@/lib/supabase/browser";

export const roomCreationCountSchema = z
  .number()
  .int()
  .nonnegative()
  .max(Number.MAX_SAFE_INTEGER);

export async function readRoomCreationCount() {
  // Explicit migration 011 boundary until hosted generated types are refreshed.
  const client = getBrowserClient() as unknown as SupabaseClient;
  const result = await client.rpc("my_room_creation_count");
  if (result.error) {
    if (["PGRST202", "42883", "42P01"].includes(result.error.code))
      throw new Error("ยังดูสถิติไม่ได้ในขณะนี้ กรุณาลองใหม่ภายหลัง");
    throw new Error("โหลดจำนวนห้องไม่สำเร็จ กรุณาลองใหม่");
  }
  const parsed = roomCreationCountSchema.safeParse(result.data);
  if (!parsed.success) throw new Error("โหลดจำนวนห้องไม่สำเร็จ กรุณาลองใหม่");
  return parsed.data;
}
