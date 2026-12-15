import { z } from "zod";

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_]{3,20}$/, "Username ใช้ a–z, 0–9 หรือ _ จำนวน 3–20 ตัว");
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, "อีเมลยาวเกินไป")
  .pipe(z.email("อีเมลไม่ถูกต้อง"));
export const passwordSchema = z
  .string()
  .min(8, "รหัสผ่านต้องมีอย่างน้อย 8 ตัว")
  .max(128, "รหัสผ่านยาวเกินไป");
export const registrationSchema = z
  .object({
    username: usernameSchema,
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((value) => value.password === value.confirmPassword, {
    path: ["confirmPassword"],
    message: "รหัสผ่านทั้งสองช่องไม่ตรงกัน",
  });
export const loginSchema = z
  .object({
    identifier: z
      .string()
      .trim()
      .toLowerCase()
      .max(254, "ชื่อผู้ใช้หรืออีเมลยาวเกินไป")
      .refine(
        (value) =>
          emailSchema.safeParse(value).success ||
          usernameSchema.safeParse(value).success,
        "กรอก Username หรืออีเมลให้ถูกต้อง",
      ),
    password: z.string().min(1, "กรุณากรอกรหัสผ่าน").max(128, "รหัสผ่านยาวเกินไป"),
  })
  .strict();
export const tokenPairSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
});
export const accountSetupMessage = "ระบบบัญชียังไม่พร้อม กรุณาลองใหม่ภายหลัง";
export const credentialMessage =
  "Username / อีเมล หรือรหัสผ่านไม่ถูกต้อง หรือยังไม่ได้ยืนยันอีเมล";

/** Only known app destinations; never redirect to a supplied origin or arbitrary path. */
export function accountNext(value: string | null | undefined): string {
  if (value === "/admin" || value === "/statistics") return value;
  return value &&
    /^\/room\/[A-HJ-NP-Z2-9]{6,8}(?:\/(?:youtube|netflix|links|uploads))?$/.test(
      value,
    )
    ? value
    : "/lobby";
}
