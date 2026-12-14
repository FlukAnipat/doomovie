import { z } from "zod";
import {
  imdbId,
  movieQuery,
  upstreamSearch,
  upstreamMovie,
  movieCard,
} from "@/lib/omdb/contracts";
import { omdbKey, omdbRoomClient } from "@/lib/omdb/server";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store", Vary: "Authorization" };
export async function GET(request: Request) {
  const fail = (error: string, status: number) =>
    Response.json({ error }, { status, headers });
  const params = new URL(request.url).searchParams;
  const detail = params.has("id");
  if (
    [...params.keys()].some(
      (key) => !["roomId", "q", "page", "id"].includes(key),
    ) ||
    [...new Set(params.keys())].some(
      (key) => params.getAll(key).length !== 1,
    ) ||
    (detail && (params.has("q") || params.has("page")))
  )
    return fail("คำขอข้อมูลหนังไม่ถูกต้อง", 400);
  const room = z.uuid().safeParse(params.get("roomId"));
  const query = (detail ? imdbId : movieQuery).safeParse(
    params.get(detail ? "id" : "q"),
  );
  const page = z
    .string()
    .regex(/^(?:[1-9]\d?|100)$/)
    .safeParse(params.get("page") ?? "1");
  if (!room.success || !query.success || !page.success)
    return fail("กรอกคำค้น 2–100 ตัว หรือ IMDb ID และระบุห้องให้ถูกต้อง", 400);
  const authorization = request.headers.get("authorization");
  if (
    !authorization ||
    authorization.length > 4096 ||
    !/^Bearer \S+$/.test(authorization)
  )
    return fail("กรุณาเข้าสู่ระบบก่อนดูข้อมูลหนัง", 401);
  try {
    const token = authorization.slice(7);
    const client = omdbRoomClient(token);
    const verified = await client.auth.getUser(token);
    if (verified.error || verified.data.user?.is_anonymous !== false)
      return fail("การเข้าสู่ระบบหมดอายุ กรุณาเข้าสู่ระบบใหม่", 401);
    const key = omdbKey();
    if (!key) return fail("ข้อมูลหนังยังไม่พร้อมให้บริการ กรุณาลองใหม่ภายหลัง", 503);
    const gate = await client.rpc("allow_omdb_room_search", {
      p_room_id: room.data,
    });
    if (gate.error) {
      if (gate.error.code === "42501")
        return fail("เฉพาะสมาชิกห้องที่เข้าสู่ระบบเท่านั้น", 403);
      if (["PGRST202", "42883"].includes(gate.error.code))
        return fail("ข้อมูลหนังยังไม่พร้อมให้บริการ กรุณาลองใหม่ภายหลัง", 503);
      return fail("ตรวจสิทธิ์ข้อมูลหนังไม่สำเร็จ", 503);
    }
    if (gate.data === "disabled")
      return fail("ผู้ดูแลปิดข้อมูลหนังชั่วคราว กรุณาลองใหม่ภายหลัง", 503);
    if (gate.data === "rate")
      return fail("เรียกข้อมูลหนังบ่อยเกินไป กรุณารอหนึ่งนาที", 429);
    if (gate.data === "budget") return fail("โควตาข้อมูลหนังของแอปวันนี้เต็มแล้ว", 429);
    if (gate.data !== "ok") return fail("ตรวจสิทธิ์ข้อมูลหนังไม่สำเร็จ", 503);
    const url = new URL("https://www.omdbapi.com/");
    url.search = new URLSearchParams(
      detail
        ? { i: query.data, plot: "full", r: "json", apikey: key }
        : { s: query.data, page: page.data, r: "json", apikey: key },
    ).toString();
    // OMDb requires the key as a query parameter. Never log/return this URL,
    // redirects, provider errors or raw responses (they may contain credentials).
    const response = await fetch(url, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    const raw = await response.text();
    if (raw.length > 256000) return fail("ข้อมูลจาก OMDb ใหญ่เกินกำหนด", 502);
    const body: unknown = JSON.parse(raw);
    if (
      typeof body === "object" &&
      body &&
      "Response" in body &&
      body.Response === "False"
    ) {
      const message = "Error" in body ? body.Error : "";
      if (message === "Movie not found!" || message === "Series not found!")
        return detail
          ? fail("ไม่พบรายละเอียดเรื่องนี้", 404)
          : Response.json(
              { items: [], total: 0, page: Number(page.data) },
              { headers },
            );
      if (message === "Request limit reached!")
        return fail("โควตา OMDb เต็มแล้ว กรุณาลองวันถัดไป", 429);
      if (message === "Invalid API key!")
        return fail("ข้อมูลหนังยังไม่พร้อมให้บริการ กรุณาลองใหม่ภายหลัง", 503);
      if (message === "Too many results.")
        return fail("คำค้นกว้างเกินไป ลองระบุชื่อให้เจาะจงขึ้น", 400);
      return fail("OMDb ไม่สามารถให้ข้อมูลได้ในขณะนี้", 502);
    }
    if (!response.ok) return fail("เชื่อมต่อ OMDb ไม่สำเร็จ", 502);
    if (!detail) {
      const result = upstreamSearch.safeParse(body);
      if (!result.success) return fail("ข้อมูลค้นหาจาก OMDb ไม่ถูกต้อง", 502);
      return Response.json(
        {
          items: result.data.Search.map(movieCard),
          total: result.data.totalResults,
          page: Number(page.data),
        },
        { headers },
      );
    }
    const parsed = upstreamMovie.safeParse(body);
    if (!parsed.success || parsed.data.imdbID !== query.data)
      return fail("รายละเอียดจาก OMDb ไม่ถูกต้อง", 502);
    const item = parsed.data;
    return Response.json(
      {
        ...movieCard(item),
        rated: item.Rated,
        runtime: item.Runtime,
        genre: item.Genre,
        director: item.Director,
        actors: item.Actors,
        plot: item.Plot,
        language: item.Language,
        country: item.Country,
        rating: item.imdbRating,
        ratings: item.Ratings.map((rating) => ({
          source: rating.Source,
          value: rating.Value,
        })),
      },
      { headers },
    );
  } catch {
    return fail("โหลดข้อมูลหนังไม่สำเร็จหรือหมดเวลารอ กรุณาลองใหม่", 502);
  }
}
