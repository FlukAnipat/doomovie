import {
  loginSchema,
  accountSetupMessage,
  credentialMessage,
} from "@/lib/account/contracts";
import { accountServer, accountIpBucket } from "@/lib/account/server";
import { isSameOrigin } from "@/lib/room/same-origin";
import { AccountBodyTooLarge, readAccountJson } from "@/lib/account/request";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store", Pragma: "no-cache" };
export async function POST(request: Request) {
  const fail = (error: string, status: number) =>
    Response.json(
      { error },
      {
        status,
        headers: {
          ...headers,
          ...(status === 429 ? { "Retry-After": "600" } : {}),
        },
      },
    );
  if (!isSameOrigin(request)) return fail("คำขอไม่ถูกต้อง", 403);
  if (!request.headers.get("content-type")?.startsWith("application/json"))
    return fail("รูปแบบคำขอไม่ถูกต้อง", 415);
  let body: unknown;
  try {
    body = await readAccountJson(request);
  } catch (cause) {
    return fail(
      cause instanceof AccountBodyTooLarge
        ? "คำขอมีขนาดใหญ่เกินไป"
        : "ข้อมูลเข้าสู่ระบบไม่ถูกต้อง",
      cause instanceof AccountBodyTooLarge ? 413 : 400,
    );
  }
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success)
    return fail("กรอก Username / อีเมล และรหัสผ่านให้ถูกต้อง", 400);
  try {
    const server = accountServer();
    const { identifier, password } = parsed.data;
    const limit = await server.admin.rpc("consume_account_login", {
      p_ip_key: server.bucket(`ip:${accountIpBucket(request)}`),
      p_identifier_key: server.bucket(`identity:${identifier}`),
    });
    if (limit.error || typeof limit.data !== "boolean")
      return fail(accountSetupMessage, 503);
    if (!limit.data)
      return fail("ลองเข้าสู่ระบบบ่อยเกินไป กรุณารอ 10 นาทีแล้วลองใหม่", 429);
    let email = identifier;
    let known = true;
    if (!identifier.includes("@")) {
      const lookup = await server.admin.rpc("account_login_email", {
        p_username: identifier,
      });
      if (lookup.error) return fail(accountSetupMessage, 503);
      // An unknown username still takes the password-auth path with the same generic error.
      email =
        typeof lookup.data === "string"
          ? lookup.data
          : "unavailable-account@invalid.example";
      known = typeof lookup.data === "string";
    }
    const { data, error } = await server.auth.signInWithPassword({
      email,
      password,
    });
    if (!known || error || !data.session || data.user?.is_anonymous !== false)
      return fail(credentialMessage, 401);
    return Response.json(
      {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      },
      { headers },
    );
  } catch {
    return fail(accountSetupMessage, 503);
  }
}
