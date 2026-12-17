"use client";

import { createClient, type Session } from "@supabase/supabase-js";
import { getPublicEnv } from "@/lib/env";
import type { Database } from "./database.types";

function createBrowserClient() {
  const env = getPublicEnv();
  return createClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    // Let the SDK schedule socket heartbeats independently of UI work.
    { realtime: { worker: typeof window !== "undefined" && !!window.Worker } },
  );
}
let client: ReturnType<typeof createBrowserClient> | undefined;
let pending: Promise<Session> | undefined;
export function getBrowserClient() {
  return (client ??= createBrowserClient());
}
export function ensureSession(): Promise<Session> {
  if (pending) return pending;
  pending = (async () => {
    const auth = getBrowserClient().auth;
    const existing = await auth.getSession();
    if (existing.error) throw new Error("ตรวจสอบการเข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่");
    if (!existing.data.session) throw new Error("กรุณาเข้าสู่ระบบด้วยบัญชีสมาชิกก่อน");
    const verified = await auth.getUser();
    if (verified.error || verified.data.user?.is_anonymous !== false)
      throw new Error("กรุณาสมัครสมาชิกหรือเข้าสู่ระบบก่อน");
    return existing.data.session;
  })().finally(() => {
    pending = undefined;
  });
  return pending;
}
