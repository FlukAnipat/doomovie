import "server-only";
import { createHmac } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { getPublicEnv } from "@/lib/env";

/** Separate ungenerated account RPC boundary until hosted types are regenerated.
 * Unknown RPC results are validated by callers, never asserted as generated types.
 */
export function accountServer() {
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!secret || !/^sb_secret_[A-Za-z0-9_-]+$/.test(secret))
    throw new Error("Account configuration unavailable");
  const env = getPublicEnv();
  const options = {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: (input: RequestInfo | URL, init?: RequestInit) =>
        fetch(input, {
          ...init,
          cache: "no-store",
          signal: AbortSignal.timeout(10_000),
        }),
    },
  };
  return {
    admin: createClient(env.NEXT_PUBLIC_SUPABASE_URL, secret, options),
    auth: createClient(
      env.NEXT_PUBLIC_SUPABASE_URL,
      env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      options,
    ).auth,
    bucket: (value: string) =>
      createHmac("sha256", secret).update(value).digest("hex"),
  };
}
export function accountIpBucket(request: Request): string {
  // Only trust Vercel's overwritten ingress header on Vercel, not caller X-Forwarded-For.
  return process.env.VERCEL === "1"
    ? request.headers
        .get("x-vercel-forwarded-for")
        ?.split(",")[0]
        ?.trim()
        .slice(0, 100) || "unknown"
    : "local-or-unconfigured-proxy";
}
