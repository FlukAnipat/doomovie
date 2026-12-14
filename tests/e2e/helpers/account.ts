import { expect, type Page } from "@playwright/test";

/** Real SDK session flow backed by local doubles, never hosted Auth mutations. */
export async function mockAccountSession(
  page: Page,
  id: string,
  username?: string,
  anonymous = false,
  destination: "/lobby" | "/admin" = "/lobby",
) {
  // Page-level fixture routes take precedence. Anything they do not explicitly
  // handle must fail locally, never reach a hosted database with a test token.
  await page.context().route("**/rest/v1/**", (route) => route.abort());
  let loggedIn = false;
  const user = {
    id,
    aud: "authenticated",
    role: "authenticated",
    email: "member@example.test",
    email_confirmed_at: new Date().toISOString(),
    app_metadata: {},
    user_metadata: username ? { username } : {},
    created_at: new Date().toISOString(),
    is_anonymous: anonymous,
  };
  const token = [
    Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString(
      "base64url",
    ),
    Buffer.from(
      JSON.stringify({
        sub: id,
        aud: "authenticated",
        role: "authenticated",
        exp: Math.floor(Date.now() / 1000) + 3600,
        is_anonymous: anonymous,
      }),
    ).toString("base64url"),
    Buffer.from("local-test-signature").toString("base64url"),
  ].join(".");
  await page.route("**/auth/v1/**", async (route) => {
    await route.abort();
    throw new Error(
      `Unmocked Auth request blocked: ${route.request().method()} ${new URL(route.request().url()).pathname}`,
    );
  });
  await page.route("**/api/auth/status", (route) =>
    route.fulfill({ json: { ready: true } }),
  );
  await page.route("**/api/auth/login", (route) => {
    loggedIn = true;
    return route.fulfill({
      json: { access_token: token, refresh_token: "local-test-refresh" },
    });
  });
  await page.route("**/auth/v1/user*", (route) =>
    route.fulfill(
      loggedIn
        ? { json: user }
        : { status: 401, json: { message: "No session" } },
    ),
  );
  await page.route("**/auth/v1/logout*", (route) => {
    loggedIn = false;
    return route.fulfill({ status: 204 });
  });
  await page.goto("/login");
  await expect(page.locator("form")).toHaveAttribute(
    "data-account-ready",
    "ready",
  );
  await page.getByLabel("Username หรืออีเมล").fill(username ?? "member");
  await page.getByLabel("รหัสผ่าน", { exact: true }).fill("only-a-test-password");
  await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
  if (anonymous)
    await expect(page.locator("main").getByRole("alert")).toContainText(
      "ยืนยันบัญชีไม่สำเร็จ",
    );
  else await expect(page).toHaveURL(new RegExp(`${destination}$`));
}
