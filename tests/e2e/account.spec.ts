import { expect, test } from "@playwright/test";
import { mockAccountSession } from "./helpers/account";

for (const role of ["admin", "member"] as const) {
  test(`verified ${role} login uses the correct dedicated destination, not the username`, async ({
    page,
  }) => {
    await page.route("**/rest/v1/rpc/my_profile", (route) =>
      route.fulfill({
        json: {
          username: "admin",
          displayName: "Admin",
          avatarPath: null,
          role,
          avatarUpload: true,
          announcement: "",
        },
      }),
    );
    await page.route("**/rest/v1/rpc/admin_settings", (route) =>
      route.fulfill({
        json: {
          revision: 0,
          avatarUpload: true,
          announcement: "",
        },
      }),
    );
    const destination = role === "admin" ? "/admin" : "/lobby";
    await mockAccountSession(
      page,
      "00000000-0000-4000-8000-000000000001",
      "admin",
      false,
      destination,
    );
    if (role === "admin") {
      await expect(
        page.getByRole("heading", { name: "จัดการแอป", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: "สร้างห้อง", exact: true }),
      ).toHaveCount(0);
      await page.goto("/login?next=%2Froom%2FABCDEFG2");
      await expect(page).toHaveURL(/\/admin$/);
      await page.goto("/lobby");
      await expect(page).toHaveURL(/\/admin$/);
      await expect(
        page.getByRole("button", { name: "สร้างห้อง", exact: true }),
      ).toHaveCount(0);
    } else {
      await expect(
        page.getByRole("button", { name: "สร้างห้อง", exact: true }),
      ).toBeVisible();
    }
  });
}

test("real-room invites require login and retain only a safe return destination", async ({
  page,
}) => {
  let joins = 0;
  await page.route("**/rest/v1/**", (route) => {
    joins++;
    return route.abort();
  });
  await page.route("**/api/auth/status", (route) =>
    route.fulfill({ json: { ready: true } }),
  );
  await page.goto("/room/ABCDEFG2");
  await expect(page).toHaveURL(/\/login\?next=%2Froom%2FABCDEFG2$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "เข้าสู่ระบบ",
  );
  await page.getByRole("link", { name: "สมัครสมาชิก", exact: true }).click();
  await expect(page).toHaveURL(/\/register\?next=%2Froom%2FABCDEFG2$/);
  expect(joins).toBe(0);
});
test("registration checks confirmation and sends normalized username without confirm-password storage", async ({
  page,
}) => {
  let signups = 0;
  await page.route("**/api/auth/status", (route) =>
    route.fulfill({ json: { ready: true } }),
  );
  await page.route("**/auth/v1/signup*", async (route) => {
    signups++;
    const body = route.request().postDataJSON();
    expect(body.email).toBe("member@example.test");
    expect(body.data).toEqual({ username: "member_one" });
    expect(body.password).toBe("test1234");
    expect(body).not.toHaveProperty("confirmPassword");
    await route.fulfill({
      json: {
        user: {
          id: "00000000-0000-4000-8000-000000000001",
          email: body.email,
          user_metadata: body.data,
        },
        session: null,
      },
    });
  });
  await page.goto("/register");
  await expect(page.locator("form")).toHaveAttribute(
    "data-account-ready",
    "ready",
  );
  await page.getByLabel("Username", { exact: true }).fill("Member_One");
  await page.getByLabel("อีเมล", { exact: true }).fill("member@example.test");
  await page.getByLabel("รหัสผ่าน", { exact: true }).fill("test1234");
  await page
    .getByLabel("ยืนยันรหัสผ่าน", { exact: true })
    .fill("different-password");
  await page.getByRole("button", { name: "สมัครสมาชิก", exact: true }).click();
  await expect(
    page.locator("main").getByRole("alert").filter({ hasText: "ไม่ตรงกัน" }),
  ).toContainText("ไม่ตรงกัน");
  expect(signups).toBe(0);
  await page.getByLabel("ยืนยันรหัสผ่าน", { exact: true }).fill("test1234");
  await page.getByRole("button", { name: "สมัครสมาชิก", exact: true }).click();
  await expect(
    page.getByText("หากสมัครอีเมลนี้ได้", { exact: false }),
  ).toBeVisible();
  expect(signups).toBe(1);
  await expect(page.getByLabel("รหัสผ่าน", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("ยืนยันรหัสผ่าน", { exact: true })).toHaveValue("");
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
    "test1234",
  );
});
test("login opens the two-choice lobby and logout returns to login", async ({
  page,
}) => {
  await mockAccountSession(
    page,
    "00000000-0000-4000-8000-000000000001",
    "member_one",
  );
  await expect(
    page.getByRole("button", { name: "สร้างห้อง", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "เข้าร่วมห้อง", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "เข้าร่วมห้อง", exact: true }).click();
  await expect(
    page.locator("main").getByRole("alert").filter({ hasText: "กรอกรหัส" }),
  ).toContainText("กรอกรหัส");
  await page.screenshot({
    path: test.info().outputPath("account-lobby.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "โปรไฟล์", exact: true }).click();
  await page.getByRole("menuitem", { name: "ออกจากระบบ", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/lobby");
  await expect(page).toHaveURL(/\/login\?next=%2Flobby$/);
});
test("missing server setup leaves a real login form and actionable error, never a fake successful login", async ({
  page,
}) => {
  let logins = 0;
  await page.route("**/api/auth/status", (route) =>
    route.fulfill({ json: { ready: false } }),
  );
  await page.route("**/api/auth/login", (route) => {
    logins++;
    return route.abort();
  });
  await page.goto("/login");
  await expect(
    page.getByText("ระบบบัญชียังไม่พร้อม", { exact: false }),
  ).toBeVisible();
  await page.getByLabel("Username หรืออีเมล").fill("member_one");
  await page.getByLabel("รหัสผ่าน", { exact: true }).fill("test-password-123");
  await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "ระบบบัญชียังไม่พร้อม",
  );
  expect(logins).toBe(0);
});
test("legacy anonymous registration links email first and keeps the same identity without retaining the password", async ({
  page,
}) => {
  const id = "00000000-0000-4000-8000-000000000001";
  await mockAccountSession(page, id, undefined, true);
  let updates = 0;
  let newUsers = 0;
  await page.route("**/auth/v1/signup*", (route) => {
    newUsers++;
    return route.abort();
  });
  await page.route("**/auth/v1/user*", async (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    updates++;
    const body = route.request().postDataJSON();
    expect(body.email).toBe("keep@example.test");
    expect(body).not.toHaveProperty("password");
    await route.fulfill({
      json: {
        user: {
          id,
          email: null,
          is_anonymous: true,
          user_metadata: body.data,
          app_metadata: {},
          aud: "authenticated",
          created_at: new Date().toISOString(),
        },
      },
    });
  });
  await page.goto("/register");
  await expect(
    page.getByText("คุณมีบัญชีชั่วคราวเดิมอยู่", { exact: false }),
  ).toBeVisible();
  await page.getByLabel("Username", { exact: true }).fill("keep_owner");
  await page.getByLabel("อีเมล", { exact: true }).fill("keep@example.test");
  await page.getByLabel("รหัสผ่าน", { exact: true }).fill("keep-password-123");
  await page
    .getByLabel("ยืนยันรหัสผ่าน", { exact: true })
    .fill("keep-password-123");
  await page.getByRole("button", { name: "สมัครสมาชิก", exact: true }).click();
  await expect(
    page.getByText("ส่งคำขอยืนยันอีเมลแล้ว", { exact: false }),
  ).toBeVisible();
  expect(updates).toBe(1);
  expect(newUsers).toBe(0);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain(
    "keep-password-123",
  );
});
