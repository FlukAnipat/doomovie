import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getBrowserClient } from "@/lib/supabase/browser";

export const dailyMusicSchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  listened: z.number().int().nonnegative(),
  enqueued: z.number().int().nonnegative(),
  listenTarget: z.literal(3),
  enqueueTarget: z.number().int().min(2).max(5),
});
export async function dailyMusic(signal: AbortSignal) {
  const result = await (getBrowserClient() as unknown as SupabaseClient)
    .rpc("my_daily_music_activity")
    .abortSignal(signal);
  if (result.error) throw new Error("โหลดภารกิจไม่สำเร็จ กรุณาลองใหม่");
  return dailyMusicSchema.parse(result.data);
}
