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
export const youtubePopularInput = z.object({ roomId: z.uuid() });
export const youtubeVideoId = z.string().regex(/^[A-Za-z0-9_-]{11}$/);
export const youtubeResults = z.object({
  items: z
    .array(
      z.object({
        videoId: youtubeVideoId,
        title: z.string().min(1).max(300),
        channel: z.string().max(200),
        duration: z.string().max(40).optional(),
        views: z
          .string()
          .regex(/^\d{1,30}$/)
          .optional(),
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
export const upstreamPopular = z.object({
  items: z
    .array(
      z.object({
        id: youtubeVideoId,
        snippet: z.object({
          title: z.string().min(1).max(300),
          channelTitle: z.string().max(200),
        }),
        contentDetails: z.object({ duration: z.string().max(40) }),
        statistics: z.object({
          viewCount: z
            .string()
            .regex(/^\d{1,30}$/)
            .optional(),
        }),
        status: z.object({ embeddable: z.boolean() }),
      }),
    )
    .max(10),
});
export function youtubeDuration(value?: string) {
  const match = value?.match(
    /^PT(?:(\d{1,5})H)?(?:(\d{1,5})M)?(?:(\d{1,5})S)?$/,
  );
  if (!match || !match.slice(1).some(Boolean)) return null;
  const [, h, m, s] = match;
  const seconds = Number(h ?? 0) * 3600 + Number(m ?? 0) * 60 + Number(s ?? 0);
  return seconds > 0 ? seconds : null;
}
export function youtubeViews(value?: string) {
  if (!value || !/^\d{1,30}$/.test(value)) return null;
  return new Intl.NumberFormat("th-TH", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(Number(value));
}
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
