import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getBrowserClient } from "@/lib/supabase/browser";
import { youtubeResults, type YouTubeResult } from "@/lib/youtube/contracts";

export const favoritesSchema = z.object({
  items: z.array(youtubeResults.shape.items.element).max(200),
});
const inputSchema = z
  .object({
    p_video_id: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
    p_title: z.string().trim().min(1).max(300),
    p_channel: z.string().max(200),
    p_favorite: z.boolean(),
    p_duration: z.string().max(40).nullable(),
    p_views: z
      .string()
      .regex(/^\d{1,30}$/)
      .nullable(),
  })
  .strict();
export async function videoFavorites(item?: YouTubeResult, favorite?: boolean) {
  const args = item
    ? inputSchema.safeParse({
        p_video_id: item.videoId,
        p_title: item.title,
        p_channel: item.channel,
        p_favorite: favorite,
        p_duration: item.duration ?? null,
        p_views: item.views ?? null,
      })
    : null;
  if (args && !args.success) throw new Error("ข้อมูลวิดีโอไม่ถูกต้อง");
  const client = getBrowserClient() as unknown as SupabaseClient;
  const result = await client
    .rpc(
      item ? "set_video_favorite" : "my_video_favorites",
      args?.success ? args.data : {},
    )
    .abortSignal(AbortSignal.timeout(10000));
  if (result.error) {
    if (result.error.code === "54000")
      throw new Error("บันทึกได้สูงสุด 200 วิดีโอ ลบบางรายการก่อนเพิ่มใหม่");
    throw new Error("รายการโปรดยังไม่พร้อม กรุณาลองใหม่ภายหลัง");
  }
  const parsed = favoritesSchema.safeParse(result.data);
  if (!parsed.success) throw new Error("โหลดรายการโปรดไม่สำเร็จ กรุณาลองใหม่");
  return parsed.data.items;
}
