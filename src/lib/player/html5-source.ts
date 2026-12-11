import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { Source } from "./types";

/** Minimal HTML5 boundary. General provider URL parsers remain Step 9. */
export function directVideoUrl(value: string): string {
  const url = new URL(value.trim());
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.hash ||
    !/\.(mp4|webm)$/i.test(url.pathname) ||
    url.pathname.includes("/storage/v1/object/sign/") ||
    url.href.length > 2048
  ) {
    throw new Error(
      "ใช้ลิงก์ HTTPS ที่ลงท้าย .mp4 หรือ .webm เท่านั้น ไม่ใช้หน้าเว็บหรือลิงก์ Storage ที่หมดอายุ",
    );
  }
  return url.href;
}

export type ResolvedVideo = {
  url: string;
  mime: "video/mp4" | "video/webm";
  refreshAfterMs?: number;
};
export async function resolveHtml5Source(
  client: SupabaseClient<Database>,
  source: Source,
  roomId: string,
  signal: AbortSignal,
): Promise<ResolvedVideo> {
  if (source.provider !== "html5" || signal.aborted)
    throw new Error("ยกเลิกการโหลดวิดีโอ");
  const mime = /\.webm(?:\?|$)/i.test(source.ref) ? "video/webm" : "video/mp4";
  if (source.ref.startsWith("https://"))
    return { url: directVideoUrl(source.ref), mime };
  const parts = source.ref.split("/");
  if (
    !/^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[A-Za-z0-9][A-Za-z0-9_.-]{0,199}\.(mp4|webm)$/.test(
      source.ref,
    ) ||
    parts[1] !== roomId
  ) {
    throw new Error("ไฟล์วิดีโอไม่ได้อยู่ในห้องนี้");
  }
  // RLS and private bucket enforce membership. Signed URLs stay in adapter memory.
  const result = await client.storage
    .from("videos")
    .createSignedUrl(source.ref, 600);
  if (signal.aborted) throw new Error("ยกเลิกการโหลดวิดีโอ");
  if (result.error || !result.data.signedUrl)
    throw new Error("เปิดไฟล์ส่วนตัวไม่สำเร็จ กรุณาลองใหม่");
  return { url: result.data.signedUrl, mime, refreshAfterMs: 480_000 };
}
