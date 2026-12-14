import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

// Operator-only command. No default password, browser endpoint or login bypass.
async function main() {
  const index = process.argv.indexOf("--username");
  const username = index >= 0 ? process.argv[index + 1] : "";
  const password = process.env.ADMIN_ACCOUNT_PASSWORD;
  delete process.env.ADMIN_ACCOUNT_PASSWORD;
  if (
    !username ||
    !/^[a-z0-9_]{3,20}$/.test(username) ||
    !password ||
    password.length < 8
  )
    throw new Error(
      "Provide a valid username and a temporary password of at least 8 characters through ADMIN_ACCOUNT_PASSWORD.",
    );
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secret || !/^sb_secret_[A-Za-z0-9_-]+$/.test(secret))
    throw new Error("Account service configuration is unavailable.");
  const client = createClient(url, secret, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: (input, init) =>
        fetch(input, {
          ...init,
          cache: "no-store",
          signal: AbortSignal.timeout(10000),
        }),
    },
  });
  const existing = await client.rpc("account_login_email", {
    p_username: username,
  });
  if (existing.error)
    throw new Error(
      "Cannot verify username availability. Check account migrations/configuration; no account was changed.",
    );
  if (existing.data)
    throw new Error(
      "This username already exists. No password or permissions were changed.",
    );
  // Auth needs an email-shaped identifier. This reserved, non-deliverable alias
  // is internal only; no personal mailbox, email confirmation or message is used.
  const email = `${randomUUID()}@accounts.doomovie.invalid`;
  const created = await client.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { username },
  });
  if (created.error || !created.data.user?.id)
    throw new Error(
      "Account creation failed. No credentials or upstream errors are printed. Check account configuration or choose another username.",
    );
  const id = created.data.user.id;
  if (!/^[0-9a-f-]{36}$/i.test(id))
    throw new Error("Account creation returned an invalid identifier.");
  process.stdout.write(
    [
      `Account created: ${username}`,
      "Administrator access is pending. The trusted project owner must apply this grant:",
      `insert into private.app_admins(user_id) values ('${id}') on conflict (user_id) do nothing;`,
      "No password or internal email is printed. No existing user was modified.",
      "",
    ].join("\n"),
  );
}

main().catch(() => {
  // Friendly but deliberately non-specific: never print credential-bearing
  // upstream request objects, server payloads, email aliases or config values.
  console.error(
    "Account was not provisioned completely. Check configuration, username availability and the private admin grant. Existing users were not modified.",
  );
  process.exitCode = 1;
});
