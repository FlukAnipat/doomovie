import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getBrowserClient } from "@/lib/supabase/browser";
import { cosmeticStyleSchema } from "./cosmetics";

const count = z.number().int().min(0).max(2000000000);
const code = z.string().regex(/^[a-z_]{3,40}$/);
export const cosmeticKind = z.enum(["color", "frame", "effect"]);
const item = z.object({
  code,
  name: z.string().min(1).max(60),
  kind: cosmeticKind,
  style: cosmeticStyleSchema,
  price: count,
  minLevel: z.number().int().min(1).max(100),
  active: z.boolean(),
  revision: count,
});
const achievement = z.object({
  code,
  name: z.string().min(1).max(60),
  metric: z.enum(["checkins", "level"]),
  target: count,
  xp: count,
  coins: count,
  itemCode: code.nullable(),
  revision: count,
});
export const rewardSettingsSchema = z.object({
  revision: count,
  dailyXp: count,
  dailyCoins: count,
  levelBase: count,
  levelStep: count,
});
export const rewardConfigSchema = z.object({
  settings: rewardSettingsSchema,
  items: z.array(item).max(100),
  achievements: z.array(achievement.extend({ active: z.boolean() })).max(100),
});
export const rewardsSchema = z.object({
  xp: count,
  coins: count,
  checkins: count,
  level: z.number().int().min(1).max(100),
  nextLevelXp: count.nullable(),
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  checkedIn: z.boolean(),
  dailyXp: count,
  dailyCoins: count,
  access: z.object({
    daily: z.boolean(),
    achievements: z.boolean(),
    shop: z.boolean(),
    inventory: z.boolean(),
    wallet: z.boolean(),
  }),
  equipped: z.object({
    color: code.nullable(),
    frame: code.nullable(),
    effect: code.nullable(),
  }),
  items: z.array(item.extend({ owned: z.boolean() })).max(100),
  achievements: z.array(achievement.extend({ claimed: z.boolean() })).max(100),
  history: z
    .array(
      z.object({
        kind: z.enum(["checkin", "achievement", "purchase"]),
        xp: z.number().int(),
        coins: z.number().int(),
        label: z.string().max(120),
        createdAt: z.string().datetime({ offset: true }),
      }),
    )
    .max(20),
});
export type Rewards = z.infer<typeof rewardsSchema>;
export type RewardConfig = z.infer<typeof rewardConfigSchema>;
export type RewardSection = "daily" | "achievements" | "shop" | "wallet";
export const rewardTitles = {
  daily: "ภารกิจประจำวัน",
  achievements: "ความสำเร็จและรางวัล",
  shop: "ร้านค้าของตกแต่ง",
  wallet: "เหรียญและสถิติ",
};

const inputs = {
  my_rewards: z.object({}).strict(),
  claim_daily_reward: z.object({}).strict(),
  claim_reward_achievement: z
    .object({ p_code: code, p_revision: count })
    .strict(),
  buy_cosmetic: z.object({ p_code: code, p_revision: count }).strict(),
  equip_cosmetic: z
    .object({ p_kind: cosmeticKind, p_code: code.nullable() })
    .strict(),
  admin_reward_config: z.object({}).strict(),
  save_reward_settings: z
    .object({
      p_revision: count,
      p_daily_xp: count.max(10000),
      p_daily_coins: count.max(10000),
      p_level_base: count.min(10).max(10000),
      p_level_step: count.max(10000),
    })
    .strict(),
  save_cosmetic_item: z
    .object({
      p_code: code,
      p_revision: count,
      p_name: z.string().trim().min(1).max(60),
      p_price: count.max(1000000),
      p_min_level: count.min(1).max(100),
      p_active: z.boolean(),
    })
    .strict(),
  save_reward_achievement: z
    .object({
      p_code: code,
      p_revision: count,
      p_name: z.string().trim().min(1).max(60),
      p_target: count.min(1).max(10000),
      p_xp: count.max(10000),
      p_coins: count.max(10000),
      p_active: z.boolean(),
    })
    .strict(),
};
export type RewardRpc = keyof typeof inputs;
export async function rewardRpc(
  name: RewardRpc,
  args: Record<string, unknown> = {},
) {
  const input = inputs[name].safeParse(args);
  if (!input.success) throw new Error("ตรวจข้อมูลที่กรอกให้ถูกต้องแล้วลองใหม่");
  const client = getBrowserClient() as unknown as SupabaseClient;
  const result = await client
    .rpc(name, input.data)
    .abortSignal(AbortSignal.timeout(10000));
  if (result.error) {
    if (result.error.code === "42501")
      throw new Error("ฟังก์ชันนี้ถูกล็อก หรือคุณไม่มีสิทธิ์ใช้งาน");
    if (result.error.code === "40001")
      throw new Error("ข้อมูลเปลี่ยนแล้ว กรุณาโหลดใหม่ก่อนยืนยัน");
    if (result.error.code === "22023")
      throw new Error("เหรียญ ระดับ หรือเงื่อนไขรับรางวัลยังไม่ครบ");
    throw new Error("ระบบรางวัลยังไม่พร้อม กรุณาลองใหม่ภายหลัง");
  }
  return result.data as unknown;
}
