import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getBrowserClient } from "@/lib/supabase/browser";
import { sourceSections } from "./sections";

const booleans = z.object({
  youtube: z.boolean().default(false),
  movies: z.boolean().default(false),
  netflix: z.boolean().default(false),
  links: z.boolean().default(false),
  uploads: z.boolean().default(false),
  screen: z.boolean().default(false),
});
export const sourceAccessSchema = z.preprocess((value) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  // An absent optional service disables that service, not the whole application.
  // An empty/non-policy payload is a read failure, not an actual admin lock.
  return sourceSections.some((key) => Object.hasOwn(value, key)) ? value : null;
}, booleans);
export type EffectiveSourceAccess = z.infer<typeof sourceAccessSchema>;
export async function readSourceAccess(
  signal: AbortSignal,
  retryTransient = false,
): Promise<EffectiveSourceAccess> {
  const client = getBrowserClient() as unknown as SupabaseClient;
  const result = await client.rpc("my_source_access").abortSignal(signal);
  // Retry an interrupted background read once, within the original deadline.
  // Never retry a denial, invalid policy, or canceled request.
  if (
    retryTransient &&
    !signal.aborted &&
    result.error &&
    (result.status === 0 || result.status >= 500)
  )
    return readSourceAccess(signal);
  const parsed = sourceAccessSchema.safeParse(result.data);
  if (result.error || !parsed.success)
    throw new Error("ตรวจสอบสถานะบริการไม่สำเร็จ กรุณาลองอีกครั้ง");
  return parsed.data;
}
