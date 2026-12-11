import { z } from "zod";
export const youtubeQuery = z
  .string()
  .trim()
  .normalize("NFC")
  .min(2, "กรอกคำค้นอย่างน้อย 2 ตัว")
  .max(100, "คำค้นยาวได้ไม่เกิน 100 ตัว")
  .refine(
    (value) => !/[\u0000-\u001f\u007f]/.test(value),
    "คำค้นมีอักขระที่ไม่รองรับ",
  );
export const youtubeSearchInput = z.object({
  roomId: z.uuid(),
  q: youtubeQuery,
});
export const youtubeVideoId = z.string().regex(/^[A-Za-z0-9_-]{11}$/);
export const youtubeResults = z.object({
  items: z
    .array(
      z.object({
        videoId: youtubeVideoId,
        title: z.string().min(1).max(300),
        channel: z.string().max(200),
      }),
    )
    .max(10),
});
export type YouTubeResult = z.infer<typeof youtubeResults>["items"][number];
export const upstreamResults = z.object({
  items: z
    .array(
      z.object({
        id: z.object({ videoId: youtubeVideoId }),
        snippet: z.object({
          title: z.string().min(1).max(300),
          channelTitle: z.string().max(200),
        }),
      }),
    )
    .max(10),
});
export function youtubeThumbnail(id: string) {
  return `https://i.ytimg.com/vi/${youtubeVideoId.parse(id)}/mqdefault.jpg`;
}
export function readableTitle(text: string) {
  const named: Record<string, string> = {
    "&amp;": "&",
    "&quot;": '"',
    "&#39;": "'",
    "&lt;": "<",
    "&gt;": ">",
  };
  return text.replace(
    /&amp;|&quot;|&#39;|&lt;|&gt;/g,
    (value) => named[value] ?? value,
  );
}
