import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getBrowserClient } from "@/lib/supabase/browser";
import { settingsSchema } from "@/lib/account/profile";
import { roomCodeSchema } from "@/lib/room/contracts";
import { sourceKeySchema } from "./sources";

const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const role = z.enum(["admin", "user"]);
export const featureKeySchema = z.enum([
  "checkin",
  "app_time",
  "levels",
  "shop",
  "inventory",
  "leaderboard",
]);
export const featureAccessSchema = z
  .array(
    z.object({
      key: featureKeySchema,
      locked: z.boolean(),
      revision: count,
      available: z.boolean(),
    }),
  )
  .max(6);
export type FeatureAccess = z.infer<typeof featureAccessSchema>;
export const consoleSettingsSchema = settingsSchema.extend({
  youtubeSearch: z.boolean().optional(),
  movieSearch: z.boolean().optional(),
});
export const overviewSchema = z.object({
  accounts: count,
  admins: count,
  rooms: count,
  online: count,
  updatedAt: z.string().datetime({ offset: true }),
});
export const accountListSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.uuid(),
        username: z.string().min(3).max(20),
        role,
        createdAt: z.string().datetime({ offset: true }),
        rooms: count,
      }),
    )
    .max(20),
  total: count,
  page: z.number().int().min(1).max(10000),
});
export const roomListSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.uuid(),
        code: roomCodeSchema,
        title: z.string().max(60),
        owner: z.string().max(20),
        createdAt: z.string().datetime({ offset: true }),
        members: z.number().int().min(0).max(5),
      }),
    )
    .max(20),
  total: count,
  page: z.number().int().min(1).max(10000),
});
export type ConsoleSettings = z.infer<typeof consoleSettingsSchema>;
export type Overview = z.infer<typeof overviewSchema>;
export type AccountList = z.infer<typeof accountListSchema>;
export type RoomList = z.infer<typeof roomListSchema>;
const pageSchema = z
  .object({
    p_query: z.string().trim().max(60),
    p_page: z.number().int().min(1).max(10000),
  })
  .strict();
const roleChangeSchema = z
  .object({ p_user_id: z.uuid(), p_expected_role: role, p_role: role })
  .strict();
const managementSchema = z
  .object({
    p_revision: count,
    p_avatar_upload: z.boolean(),
    p_announcement: z.string().max(200),
    p_youtube_search: z.boolean(),
    p_movie_search: z.boolean(),
  })
  .strict();
export async function adminConsoleRpc(
  name:
    | "admin_feature_access"
    | "save_admin_feature_access"
    | "admin_source_access"
    | "admin_screen_readiness"
    | "restore_screen_policy"
    | "save_admin_source_access"
    | "admin_overview"
    | "admin_accounts"
    | "admin_rooms"
    | "admin_set_account_role"
    | "save_app_management",
  args: Record<string, unknown> = {},
) {
  const input = (
    name === "admin_overview" ||
    name === "admin_feature_access" ||
    name === "admin_source_access" ||
    name === "admin_screen_readiness" ||
    name === "restore_screen_policy"
      ? z.object({}).strict()
      : name === "save_admin_source_access"
        ? z
            .object({
              p_key: sourceKeySchema,
              p_revision: count,
              p_locked: z.boolean(),
            })
            .strict()
        : name === "save_admin_feature_access"
          ? z
              .object({
                p_key: featureKeySchema,
                p_revision: count,
                p_locked: z.boolean(),
              })
              .strict()
          : name === "admin_set_account_role"
            ? roleChangeSchema
            : name === "save_app_management"
              ? managementSchema
              : pageSchema
  ).safeParse(args);
  if (!input.success) throw new Error("ตรวจข้อมูลที่กรอกให้ถูกต้องแล้วลองใหม่");
  const client = getBrowserClient() as unknown as SupabaseClient;
  const result = await client
    .rpc(name, input.data)
    .abortSignal(AbortSignal.timeout(10000));
  if (result.error) {
    if (name === "restore_screen_policy" && result.error.code === "23514")
      throw new Error(
        "โครงสร้างการตั้งค่าบริการยังเป็นรุ่นเก่า กรุณาให้ผู้ดูแลปรับปรุงระบบก่อนเตรียมแชร์จอ",
      );
    if (name === "restore_screen_policy" && result.error.code === "55000")
      throw new Error(
        "ระบบส่งภาพหรือสถานะแชร์จอยังติดตั้งไม่ครบ กรุณาให้ผู้ดูแลตรวจการติดตั้ง",
      );
    if (result.error.code === "42501")
      throw new Error("คุณไม่มีสิทธิ์เข้าหน้านี้ กรุณาติดต่อผู้ดูแล");
    if (result.error.code === "40001")
      throw new Error("ข้อมูลมีการเปลี่ยนแปลง กรุณาโหลดใหม่ก่อนทำรายการ");
    if (result.error.code === "22023")
      throw new Error("ทำรายการนี้ไม่ได้ กรุณาตรวจข้อมูลและสิทธิ์ของบัญชี");
    throw new Error("ข้อมูลส่วนนี้ยังไม่พร้อม กรุณาลองใหม่ภายหลัง");
  }
  if (
    name === "save_admin_source_access" ||
    name === "save_app_management" ||
    name === "restore_screen_policy"
  )
    window.dispatchEvent(new Event("doomovie:source-access-updated"));
  return result.data as unknown;
}
