import { createClient } from "@supabase/supabase-js";
import { getPublicEnv } from "@/lib/env";
import type { Database } from "@/lib/supabase/database.types";
import { createRoomSchema, roomError } from "@/lib/room/contracts";
import { createRoom } from "@/lib/room/create";
import { isSameOrigin } from "@/lib/room/same-origin";

const headers = { "Cache-Control": "no-store" };
export async function POST(request: Request) {
  const fail = (message: string, status: number) =>
    Response.json({ error: message }, { status, headers });
  if (!isSameOrigin(request)) return fail("คำขอไม่ถูกต้อง", 403);
  const authorization = request.headers.get("authorization");
  if (!authorization?.match(/^Bearer \S+$/))
    return fail("กรุณาเข้าสู่ระบบก่อน", 401);
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return fail("รูปแบบคำขอไม่ถูกต้อง", 415);
  try {
    const body = await request.text();
    if (body.length > 1024) return fail("คำขอมีขนาดใหญ่เกินไป", 413);
    const parsed = createRoomSchema.safeParse(JSON.parse(body));
    if (!parsed.success) return fail("ชื่อเล่นไม่ถูกต้อง", 400);
    const env = getPublicEnv();
    const client = createClient<Database>(
      env.NEXT_PUBLIC_SUPABASE_URL,
      env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      {
        global: { headers: { Authorization: authorization } },
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
      },
    );
    const user = await client.auth.getUser(authorization.slice(7));
    if (user.error || !user.data.user || user.data.user.is_anonymous !== false)
      return fail("การเข้าสู่ระบบหมดอายุ กรุณาเข้าสู่ระบบใหม่", 401);
    const result = await createRoom(client, parsed.data.nickname);
    if (result.error || !result.data)
      return fail(roomError(result.error?.code), 503);
    return Response.json({ code: result.data.code }, { status: 201, headers });
  } catch {
    return fail("คำขอไม่สำเร็จ กรุณาลองใหม่", 400);
  }
}
