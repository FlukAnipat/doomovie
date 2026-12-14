import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getBrowserClient } from "@/lib/supabase/browser";

export const profileSchema = z.object({
  username: z.string(),
  displayName: z.string().min(1).max(40),
  avatarPath: z.string().nullable(),
  role: z.enum(["admin", "member"]),
  avatarUpload: z.boolean(),
  announcement: z.string().max(200),
});
export const settingsSchema = z.object({
  revision: z.number().int().nonnegative(),
  avatarUpload: z.boolean(),
  announcement: z.string().max(200),
});
export const displayNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .regex(/^[^\u0000-\u001f\u007f]+$/);
export type Profile = z.infer<typeof profileSchema>;
export class ProfileRpcError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
// Explicit boundary for migration 010 until hosted generated types are refreshed.
export async function profileRpc(
  name:
    "my_profile" | "save_my_profile" | "admin_settings" | "save_admin_settings",
  args?: Record<string, unknown>,
) {
  const client = getBrowserClient() as unknown as SupabaseClient;
  const result = await client.rpc(name, args);
  if (result.error) {
    if (result.error.code === "42501")
      throw new ProfileRpcError(
        "42501",
        name === "admin_settings" || name === "save_admin_settings"
          ? "ไม่มีสิทธิ์ผู้ดูแล: บัญชีนี้ยังไม่ได้รับ role admin หรือถูกถอนสิทธิ์แล้ว"
          : "ไม่มีสิทธิ์ใช้งานส่วนนี้ หรือฟังก์ชันถูกล็อก",
      );
    if (result.error.code === "40001")
      throw new Error("การตั้งค่าถูกแก้ไขแล้ว กรุณาโหลดใหม่ก่อนบันทึก");
    throw new ProfileRpcError(
      result.error.code || "unknown",
      "ระบบยังไม่พร้อม กรุณาตรวจ SQL 010 หรือลองใหม่",
    );
  }
  return result.data as unknown;
}

export async function prepareAvatar(file: File): Promise<Blob> {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 5 * 1024 * 1024
  )
    throw new Error("เลือกรูป JPEG, PNG หรือ WebP ไม่เกิน 5 MB");
  const image = await createImageBitmap(file);
  try {
    if (image.width * image.height > 24_000_000)
      throw new Error("รูปมีขนาดใหญ่เกินไป");
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("เบราว์เซอร์ไม่รองรับการเตรียมรูป");
    const side = Math.min(image.width, image.height);
    context.drawImage(
      image,
      (image.width - side) / 2,
      (image.height - side) / 2,
      side,
      side,
      0,
      0,
      256,
      256,
    );
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/webp", 0.85),
    );
    if (!blob || blob.type !== "image/webp" || blob.size > 262144)
      throw new Error("เตรียมรูปไม่สำเร็จ");
    return blob;
  } finally {
    image.close();
  }
}
