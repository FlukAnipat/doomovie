import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getBrowserClient } from "@/lib/supabase/browser";
export const statisticsAccessSchema = z.object({
  statistics: z.boolean(),
  appTime: z.boolean(),
});
export const statisticsSchema = z.object({
  preferences: z.object({
    genre: z.string().max(40),
    artist: z.string().max(80),
  }),
  total: z.number().int().nonnegative(),
  items: z
    .array(
      z.object({
        displayName: z.string().min(1).max(40),
        self: z.boolean(),
        seconds: z.number().int().nonnegative(),
        songs: z.number().int().nonnegative(),
        genre: z.string().max(40),
        artist: z.string().max(80),
      }),
    )
    .max(25),
});
export const preferencesSchema = z
  .object({
    p_genre: z
      .string()
      .trim()
      .max(40)
      .refine((value) => !/[\u0000-\u001f\u007f]/.test(value)),
    p_artist: z
      .string()
      .trim()
      .max(80)
      .refine((value) => !/[\u0000-\u001f\u007f]/.test(value)),
  })
  .strict();
export async function statisticsRpc(
  name: "my_statistics_access" | "member_statistics" | "save_music_preferences",
  args: Record<string, unknown>,
  signal: AbortSignal,
) {
  const result = await (getBrowserClient() as unknown as SupabaseClient)
    .rpc(name, args)
    .abortSignal(signal);
  if (result.error?.code === "42501")
    throw new Error("ฟังก์ชันนี้ไม่พร้อมใช้งานชั่วคราว");
  if (result.error) throw new Error("โหลดสถิติไม่สำเร็จ กรุณาลองใหม่");
  return result.data as unknown;
}
