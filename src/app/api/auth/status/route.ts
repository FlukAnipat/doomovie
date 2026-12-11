import { accountServer } from "@/lib/account/server";

export async function GET() {
  let ready = false;
  let reason = "server_config";
  try {
    const server = accountServer();
    reason = "account_connection";
    const { data, error } = await server.admin.rpc("account_auth_ready");
    ready = !error && data === true;
    if (error && ["PGRST202", "42883"].includes(error.code))
      reason = "account_sql";
  } catch {
    /* Configuration details and secrets never leave the server. */
  }
  return Response.json(ready ? { ready } : { ready, reason }, {
    headers: { "Cache-Control": "no-store" },
  });
}
