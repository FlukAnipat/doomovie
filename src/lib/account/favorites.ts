import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getBrowserClient } from "@/lib/supabase/browser";
import { youtubeResults, type YouTubeResult } from "@/lib/youtube/contracts";

export const favoritesSchema = z.object({
  items: z.array(youtubeResults.shape.items.element).max(200),
  collections: z
    .array(z.object({ id: z.uuid(), name: z.string().min(1).max(40) }))
    .max(20)
    .default([]),
  members: z
    .array(
      z.object({
        collectionId: z.uuid(),
        videoId: z.string().regex(/^[A-Za-z0-9_-]{11}$/),
      }),
    )
    .max(4000)
    .default([]),
});
export type FavoriteLibrary = z.infer<typeof favoritesSchema>;
export const collectionNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .refine((value) => !/[\u0000-\u001f\u007f]/.test(value));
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
export async function videoFavoriteLibrary(
  item?: YouTubeResult,
  favorite?: boolean,
) {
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
  return parsed.data;
}
export async function videoFavorites(item?: YouTubeResult, favorite?: boolean) {
  return (await videoFavoriteLibrary(item, favorite)).items;
}
export async function createFavoriteCollection(
  name: string,
): Promise<FavoriteLibrary> {
  const args = { p_name: collectionNameSchema.parse(name) };
  return collectionRpc("create_favorite_collection", args);
}
export async function setFavoriteCollection(
  item: YouTubeResult,
  collectionId: string,
  selected: boolean,
): Promise<FavoriteLibrary> {
  const video = inputSchema.parse({
    p_video_id: item.videoId,
    p_title: item.title,
    p_channel: item.channel,
    p_favorite: selected,
    p_duration: item.duration ?? null,
    p_views: item.views ?? null,
  });
  const { p_favorite, ...metadata } = video;
  return collectionRpc("set_favorite_collection_video", {
    ...metadata,
    p_collection_id: z.uuid().parse(collectionId),
    p_selected: p_favorite,
  });
}
export async function renameFavoriteCollection(
  collectionId: string,
  name: string,
  expectedName: string,
): Promise<FavoriteLibrary> {
  return collectionRpc("rename_favorite_collection", {
    p_collection_id: z.uuid().parse(collectionId),
    p_name: collectionNameSchema.parse(name),
    p_expected_name: collectionNameSchema.parse(expectedName),
  });
}
async function collectionRpc(name: string, args: Record<string, unknown>) {
  const result = await (getBrowserClient() as unknown as SupabaseClient)
    .rpc(name, args)
    .abortSignal(AbortSignal.timeout(10000));
  if (result.error?.code === "54000")
    throw new Error("เก็บได้สูงสุด 20 หมวดและ 200 วิดีโอ");
  if (result.error?.code === "23505") throw new Error("มีหมวดชื่อนี้แล้ว กรุณาใช้ชื่ออื่น");
  if (result.error?.code === "40001")
    throw new Error("ชื่อหมวดถูกแก้ไขจากที่อื่นแล้ว กรุณาโหลดใหม่ก่อนแก้ไข");
  if (result.error && ["PGRST202", "42883"].includes(result.error.code))
    throw new Error("ระบบจัดการหมวดยังติดตั้งไม่ครบ กรุณาให้ผู้ดูแลตรวจฐานข้อมูล");
  if (result.error) throw new Error("บันทึกหมวดรายการโปรดไม่สำเร็จ กรุณาลองใหม่");
  return favoritesSchema.parse(result.data);
}
