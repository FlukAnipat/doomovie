import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import type { Source } from "./types";
import { classify } from "@/lib/source/classify";

/** Classifier guards URLs; unknown media is admitted only after sender metadata probe. */
export function directVideoUrl(value: string): string {
  const result = classify(value);
  if (result.kind === "invalid") throw new Error(result.reason);
  if (result.kind !== "html5" && result.kind !== "unknown_media")
    throw new Error("ใช้ลิงก์ไฟล์วิดีโอที่เข้าถึงได้โดยตรง");
  const url = new URL(result.url);
  if (url.pathname.includes("/storage/v1/object/sign/"))
    throw new Error("ไม่บันทึกลิงก์ Storage ที่หมดอายุ ใช้ไฟล์ส่วนตัวของห้องแทน");
  return result.url;
}

export type ResolvedVideo = {
  url: string;
  mime: "video/mp4" | "video/webm" | "video/ogg" | null;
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
  const path = source.ref.startsWith("https://")
    ? new URL(source.ref).pathname
    : source.ref;
  const mime = /\.webm$/i.test(path)
    ? "video/webm"
    : /\.ogv$/i.test(path)
      ? "video/ogg"
      : /\.(mp4|m4v)$/i.test(path)
        ? "video/mp4"
        : null;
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
