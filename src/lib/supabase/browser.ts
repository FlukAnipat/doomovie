"use client";

import { createClient, type Session } from "@supabase/supabase-js";
import { getPublicEnv } from "@/lib/env";
import type { Database } from "./database.types";

function createBrowserClient() {
  const env = getPublicEnv();
  return createClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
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
    if (existing.error) throw new Error("อ่าน session ไม่สำเร็จ กรุณาลองใหม่");
    if (existing.data.session) return existing.data.session;
    const result = await auth.signInAnonymously();
    if (result.error || !result.data.session)
      throw new Error("เข้าสู่ระบบไม่สำเร็จ กรุณารอสักครู่แล้วลองใหม่");
    return result.data.session;
  })().finally(() => {
    pending = undefined;
  });
  return pending;
}
