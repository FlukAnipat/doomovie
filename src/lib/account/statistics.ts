import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getBrowserClient } from "@/lib/supabase/browser";
import { cosmeticStyleSchema } from "./cosmetics";
export const statisticsAccessSchema = z.object({
  statistics: z.boolean(),
  appTime: z.boolean(),
});
const cosmeticStyle = cosmeticStyleSchema.nullable().catch(null);
export const statisticsPresentationSchema = z.object({
  avatarPath: z
    .string()
    .regex(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/avatar\.webp$/i,
    )
    .nullable()
    .catch(null),
  color: cosmeticStyle,
  frame: cosmeticStyle,
  effect: cosmeticStyle,
  level: z.number().int().min(1).max(100).catch(1),
  progress: z
    .object({
      xp: z.number().int().nonnegative(),
      levelStartXp: z.number().int().nonnegative(),
      nextLevelXp: z.number().int().positive().nullable(),
    })
    .optional(),
});
export function levelProgress(
  presentation: z.infer<typeof statisticsPresentationSchema>,
) {
  const progress = presentation.progress;
  if (!progress) return null;
  if (presentation.level === 100 && progress.nextLevelXp === null)
    return { earned: 0, required: 0, remaining: 0, percent: 100, max: true };
  if (
    progress.nextLevelXp === null ||
    progress.nextLevelXp <= progress.levelStartXp ||
    progress.xp < progress.levelStartXp ||
    progress.xp >= progress.nextLevelXp
  )
    return null;
  const earned = progress.xp - progress.levelStartXp;
  const required = progress.nextLevelXp - progress.levelStartXp;
  return {
    earned,
    required,
    remaining: required - earned,
    percent: (earned / required) * 100,
    max: false,
  };
}
export const statisticsSchema = z.object({
  preferences: z
    .object({
      genre: z.string().max(40),
      artist: z.string().max(80),
    })
    .optional(),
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
        presentation: statisticsPresentationSchema.optional(),
        topSong: z
          .object({
            videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
            title: z.string().max(300).nullable(),
            days: z.number().int().positive(),
          })
          .nullable()
          .optional(),
      }),
    )
    .max(25),
});
export function parseMemberStatistics(value: unknown) {
  const parsed = statisticsSchema.safeParse(value);
  if (!parsed.success)
    throw new Error("รูปแบบข้อมูลสถิติไม่ตรงกับระบบ กรุณาโหลดใหม่หรือให้ผู้ดูแลตรวจฐานข้อมูล");
  return parsed.data;
}
export function usageTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0 นาที";
  const minutes = Math.floor(seconds / 60);
  if (!minutes) return "ไม่ถึง 1 นาที";
  const hours = Math.floor(minutes / 60);
  return hours
    ? `${hours.toLocaleString("th-TH")} ชม.${minutes % 60 ? ` ${minutes % 60} นาที` : ""}`
    : `${minutes} นาที`;
}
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
