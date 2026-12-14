import { z } from "zod";

const publicEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url().superRefine((value, context) => {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      // z.url() already reports malformed input; refinements must not throw.
      return;
    }
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";

    if (
      (url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) {
      context.addIssue({
        code: "custom",
        message: "ต้องเป็น HTTPS origin หรือ HTTP localhost สำหรับ Supabase local",
      });
    }
  }),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z
    .string()
    .regex(/^sb_publishable_[A-Za-z0-9_-]+$/),
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;

/** Pure validation: errors name invalid fields, never echo their values. */
export function parsePublicEnv(input: unknown): PublicEnv {
  const result = publicEnvSchema.safeParse(input);

  if (!result.success) {
    const fields = [
      ...new Set(result.error.issues.map((issue) => issue.path.join("."))),
    ];
    throw new Error(
      `ตั้งค่า environment ไม่ครบหรือไม่ถูกต้อง: ${fields.join(", ")} ` +
        "คัดลอก .env.example เป็น .env.local แล้วใส่ Supabase URL และ publishable key " +
        "(ห้ามใช้ secret หรือ service role key) จากนั้นเริ่มเซิร์ฟเวอร์ใหม่",
    );
  }

  return result.data;
}

export function getPublicEnv(): PublicEnv {
  // Next.js only inlines NEXT_PUBLIC_* values accessed with literal property names.
  try {
    return parsePublicEnv({
      NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    });
  } catch {
    throw new Error("บริการยังไม่พร้อม กรุณาลองใหม่ภายหลัง");
  }
}
