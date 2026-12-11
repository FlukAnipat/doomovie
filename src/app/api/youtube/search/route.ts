import {
  youtubeSearchInput,
  upstreamResults,
  readableTitle,
  youtubePopularInput,
  upstreamPopular,
} from "@/lib/youtube/contracts";
import { youtubeKey, youtubeRoomClient } from "@/lib/youtube/server";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store", Vary: "Authorization" };
export async function GET(request: Request) {
  const fail = (error: string, status: number, retry?: number) =>
    Response.json(
      { error },
      {
        status,
        headers: {
          ...headers,
          ...(retry ? { "Retry-After": String(retry) } : {}),
        },
      },
    );
  const url = new URL(request.url);
  const popular = url.searchParams.get("mode") === "popular";
  if (
    (url.searchParams.has("mode") &&
      (!popular || url.searchParams.getAll("mode").length !== 1)) ||
    url.searchParams.getAll("q").length !== (popular ? 0 : 1) ||
    url.searchParams.getAll("roomId").length !== 1
  )
    return fail("คำขอค้นหาไม่ถูกต้อง", 400);
  const parsed = (popular ? youtubePopularInput : youtubeSearchInput).safeParse(
    {
      q: url.searchParams.get("q"),
      roomId: url.searchParams.get("roomId"),
    },
  );
  if (!parsed.success) return fail("กรอกคำค้น 2–100 ตัว และระบุห้องให้ถูกต้อง", 400);
  const authorization = request.headers.get("authorization");
  if (
    !authorization ||
    authorization.length > 4096 ||
    !/^Bearer \S+$/.test(authorization)
  )
    return fail("กรุณาเข้าสู่ระบบก่อนค้นหา", 401);
  try {
    const token = authorization.slice(7);
    const client = youtubeRoomClient(token);
    const verified = await client.auth.getUser(token);
    if (verified.error || verified.data.user?.is_anonymous !== false)
      return fail("session หมดอายุ กรุณาเข้าสู่ระบบใหม่", 401);
    const key = youtubeKey();
    if (!key)
      return fail(
        "ผู้ดูแลยังไม่ได้ตั้ง YOUTUBE_API_KEY · ใช้วางลิงก์ YouTube ได้ตามปกติ",
        503,
      );
    const gate = await client.rpc("allow_youtube_room_search", {
      p_room_id: parsed.data.roomId,
    });
    if (gate.error) {
      if (gate.error.code === "42501")
        return fail("เฉพาะสมาชิกที่มีสิทธิ์ควบคุมห้องเท่านั้นที่ค้นหาได้", 403);
      if (["PGRST202", "42883"].includes(gate.error.code))
        return fail(
          "ผู้ดูแลต้องติดตั้ง SQL 005 สำหรับการค้นหาก่อน · การวางลิงก์ยังใช้ได้",
          503,
        );
      return fail("ตรวจสิทธิ์ค้นหาไม่สำเร็จ กรุณาลองใหม่", 503);
    }
    if (gate.data === "rate") return fail("ค้นหาบ่อยเกินไป กรุณารอสักครู่", 429, 60);
    if (gate.data === "budget")
      return fail("งบค้นหาของแอปวันนี้เต็มแล้ว · ใช้วางลิงก์ YouTube แทนได้", 429, 3600);
    if (gate.data !== "ok") return fail("ตรวจสิทธิ์ค้นหาไม่สำเร็จ", 503);
    const upstream = new URL(
      `https://youtube.googleapis.com/youtube/v3/${popular ? "videos" : "search"}`,
    );
    upstream.search = new URLSearchParams(
      popular
        ? {
            chart: "mostPopular",
            regionCode: "TH",
            videoCategoryId: "10",
            part: "snippet,contentDetails,statistics,status",
            maxResults: "10",
            fields:
              "items(id,snippet(title,channelTitle),contentDetails/duration,statistics/viewCount,status/embeddable)",
          }
        : {
            q: youtubeSearchInput.parse(parsed.data).q,
            part: "snippet",
            type: "video",
            videoEmbeddable: "true",
            maxResults: "10",
            relevanceLanguage: "th",
            regionCode: "TH",
            order: "relevance",
            fields: "items(id/videoId,snippet(title,channelTitle))",
          },
    ).toString();
    // Only public provider results are cached, never membership decisions or our responses.
    // Keep the API key out of URLs/logs; Google's documented system header is supported.
    const response = await fetch(upstream, {
      headers: { "X-Goog-Api-Key": key },
      cache: "force-cache",
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(10_000),
    });
    const text = await response.text();
    if (text.length > 256_000) return fail("ข้อมูลค้นหาจาก YouTube ไม่ถูกต้อง", 502);
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return fail("YouTube ตอบกลับไม่ถูกต้อง กรุณาลองใหม่", 502);
    }
    if (!response.ok) {
      const reasons =
        typeof body === "object" &&
        body !== null &&
        "error" in body &&
        typeof body.error === "object" &&
        body.error !== null &&
        "errors" in body.error &&
        Array.isArray(body.error.errors)
          ? body.error.errors.map((item: unknown) =>
              typeof item === "object" && item !== null && "reason" in item
                ? item.reason
                : null,
            )
          : [];
      if (
        reasons.some(
          (reason) =>
            reason === "quotaExceeded" || reason === "dailyLimitExceeded",
        )
      )
        return fail("โควตา YouTube ของผู้ให้บริการเต็มแล้ว · ใช้วางลิงก์แทนได้", 503);
      if (response.status === 429)
        return fail("YouTube จำกัดการค้นหาชั่วคราว กรุณารอสักครู่", 429, 60);
      return fail(
        "ค้นหา YouTube ไม่สำเร็จ ผู้ดูแลควรตรวจ API key และการเปิด YouTube Data API v3",
        502,
      );
    }
    if (popular) {
      const result = upstreamPopular.safeParse(body);
      if (!result.success) return fail("ข้อมูลรายการจาก YouTube ไม่ถูกต้อง", 502);
      return Response.json(
        {
          items: result.data.items
            .filter((item) => item.status.embeddable)
            .map((item) => ({
              videoId: item.id,
              title: readableTitle(item.snippet.title),
              channel: readableTitle(item.snippet.channelTitle),
              duration: item.contentDetails.duration,
              views: item.statistics.viewCount,
            })),
        },
        { headers },
      );
    }
    const result = upstreamResults.safeParse(body);
    if (!result.success) return fail("ข้อมูลค้นหาจาก YouTube ไม่ถูกต้อง", 502);
    return Response.json(
      {
        items: result.data.items.map((item) => ({
          videoId: item.id.videoId,
          title: readableTitle(item.snippet.title),
          channel: readableTitle(item.snippet.channelTitle),
        })),
      },
      { headers },
    );
  } catch {
    return fail("ค้นหา YouTube ไม่สำเร็จหรือหมดเวลารอ กรุณาลองใหม่", 502);
  }
}
