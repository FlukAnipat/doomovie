import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { getPublicEnv } from "@/lib/env";
import { isSameOrigin } from "@/lib/room/same-origin";
import { screenStatusSchema } from "@/lib/screen/contracts";
import { screenTurnConfig } from "@/lib/screen/turn";

export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store" };
export async function POST(request: Request) {
  const fail = (status: number) =>
    Response.json(
      { error: "เตรียมเครือข่ายแชร์จอไม่สำเร็จ กรุณาลองใหม่หรือติดต่อผู้ดูแล" },
      { status, headers },
    );
  if (!isSameOrigin(request)) return fail(403);
  const authorization = request.headers.get("authorization");
  if (!authorization?.match(/^Bearer \S+$/)) return fail(401);
  try {
    const text = await request.text();
    if (text.length > 256) return fail(413);
    const body = z
      .object({ roomId: z.uuid() })
      .strict()
      .safeParse(JSON.parse(text));
    if (!body.success) return fail(400);
    const env = getPublicEnv();
    const client = createClient(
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
      return fail(401);
    // The existing security-definer RPC verifies admitted membership and service
    // access using the caller JWT; never use a service-role client here.
    const result = await client
      .rpc("room_screen_status", {
        p_room_id: body.data.roomId,
        p_after: 0,
        p_live: false,
      })
      .abortSignal(AbortSignal.timeout(8000));
    const status = screenStatusSchema.safeParse(result.data);
    if (result.error || !status.success || !status.data.allowed)
      return fail(403);
    return Response.json(screenTurnConfig(), { headers });
  } catch {
    return fail(503);
  }
}
