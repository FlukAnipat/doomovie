import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getBrowserClient } from "@/lib/supabase/browser";
export const memberEditSchema = z
  .object({
    displayName: z.string().trim().min(1).max(40),
    coins: z.number().int().min(0).max(2000000000),
    xp: z.number().int().min(0).max(2000000000),
    checkins: z.number().int().min(0).max(2000000000),
    genre: z.string().trim().max(40),
    artist: z.string().trim().max(80),
  })
  .strict();
export const memberDetailSchema = z.object({
  values: memberEditSchema,
  level: z.number().int().min(1).max(100),
  levelBase: z.number().int().positive(),
  levelStep: z.number().int().nonnegative(),
});
export async function adminMemberDetail(
  id: string,
  edit?: {
    expected: z.infer<typeof memberEditSchema>;
    values: z.infer<typeof memberEditSchema>;
    reason: string;
  },
) {
  const args: Record<string, unknown> = { p_user_id: z.uuid().parse(id) };
  if (edit) {
    args.p_expected = memberEditSchema.parse(edit.expected);
    args.p_values = memberEditSchema.parse(edit.values);
    args.p_reason = z.string().trim().min(3).max(200).parse(edit.reason);
  }
  const result = await (getBrowserClient() as unknown as SupabaseClient)
    .rpc(edit ? "admin_save_member_details" : "admin_member_details", args)
    .abortSignal(AbortSignal.timeout(10000));
  if (result.error?.code === "40001")
    throw new Error("ข้อมูลเปลี่ยนแล้ว กรุณาปิดและเปิดแก้ไขใหม่");
  if (result.error?.code === "42501") throw new Error("ไม่มีสิทธิ์แก้ไขสมาชิก");
  if (result.error)
    throw new Error("จัดการสมาชิกไม่สำเร็จ กรุณาตรวจการติดตั้งฐานข้อมูลแล้วลองใหม่");
  const parsed = memberDetailSchema.safeParse(result.data);
  if (!parsed.success) throw new Error("โหลดข้อมูลสมาชิกไม่สำเร็จ");
  return parsed.data;
}
