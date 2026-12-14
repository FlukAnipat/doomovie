import { expect, test, type Page } from "@playwright/test";
import { mockAccountSession } from "./helpers/account";

async function openProfile(page: Page) {
  await page.getByRole("button", { name: "โปรไฟล์", exact: true }).click();
  await page
    .getByRole("menuitem", { name: "โปรไฟล์ของฉัน", exact: true })
    .click();
}

test("profile dropdown uses accessible navigation, locks unreleased features and exposes admin only after role verification", async ({
  page,
}) => {
  await mockAccountSession(
    page,
    "00000000-0000-4000-8000-000000000001",
    "member_one",
  );
  let role = "member";
  await page.route("**/rest/v1/rpc/my_profile", (route) =>
    route.fulfill({
      json: {
        username: "member_one",
        displayName: "Fluk",
        avatarPath: null,
        role,
        avatarUpload: true,
        announcement: "",
      },
    }),
  );
  await page.route("**/rest/v1/rpc/admin_settings", (route) =>
    route.fulfill({
      json: { revision: 0, avatarUpload: true, announcement: "" },
    }),
  );
  const trigger = page.getByRole("button", { name: "โปรไฟล์", exact: true });
  await trigger.click();
  const menu = page.getByRole("menu", { name: "เมนูบัญชี" });
  await expect(menu).toBeVisible();
  await expect(trigger).toHaveAttribute("aria-haspopup", "menu");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("menuitem", { name: /ภารกิจประจำวัน/ }),
  ).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("menuitem", { name: /จัดการแอป/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.press("ArrowDown");
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await trigger.click();
    await expect(menu).toBeVisible();
    const bounds = await menu.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(800);
    await page.screenshot({
      path: test.info().outputPath(`profile-dropdown-${width}.png`),
      fullPage: true,
    });
    await page.keyboard.press("Escape");
  }
  role = "admin"; // Local server double: never a client-side permission grant.
  await trigger.click();
  await page.getByRole("menuitem", { name: "จัดการแอป", exact: true }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(
    page.getByRole("heading", { name: "จัดการแอป", exact: true }),
  ).toBeVisible();
});

test("profile upload re-encodes an image and only writes its own private avatar path", async ({
  page,
}) => {
  const id = "00000000-0000-4000-8000-000000000001";
  await mockAccountSession(page, id, "member_one");
  let path: string | null = null;
  let uploads = 0;
  const value = () => ({
    username: "member_one",
    displayName: "Member",
    avatarPath: path,
    role: "member",
    avatarUpload: true,
    announcement: "",
  });
  await page.route("**/rest/v1/rpc/my_profile", (route) =>
    route.fulfill({ json: value() }),
  );
  await page.route("**/rest/v1/rpc/save_my_profile", (route) => {
    expect(route.request().postDataJSON().p_avatar_path).toBe(
      `${id}/avatar.webp`,
    );
    path = `${id}/avatar.webp`;
    return route.fulfill({ json: value() });
  });
  await page.route(
    `**/storage/v1/object/avatars/${id}/avatar.webp`,
    (route) => {
      uploads++;
      expect(route.request().headers()["x-upsert"]).toBe("true");
      expect(route.request().postDataBuffer()!.toString("latin1")).toContain(
        "RIFF",
      );
      return route.fulfill({ json: { Key: `avatars/${id}/avatar.webp` } });
    },
  );
  await page.route(
    `**/storage/v1/object/sign/avatars/${id}/avatar.webp`,
    (route) =>
      route.fulfill({
        json: {
          signedURL: `/object/sign/avatars/${id}/avatar.webp?token=local-double`,
        },
      }),
  );
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 8;
    canvas.getContext("2d")!.fillRect(0, 0, 8, 8);
    return canvas.toDataURL("image/png").split(",")[1]!;
  });
  await page.route("**/storage/v1/object/sign/**?token=local-double", (route) =>
    route.fulfill({
      contentType: "image/png",
      body: Buffer.from(png, "base64"),
    }),
  );
  await openProfile(page);
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("button", { name: "เลือกรูป", exact: true }).click(),
  ]);
  await chooser.setFiles({
    name: "photo.png",
    mimeType: "image/png",
    buffer: Buffer.from(png, "base64"),
  });
  await expect(page.getByText("photo.png", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "บันทึกโปรไฟล์", exact: true }).click();
  await expect(page.getByText("บันทึกโปรไฟล์แล้ว", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("img", { name: "รูปโปรไฟล์", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "ปิดหน้าต่าง" }).click();
  await expect(
    page.getByRole("button", { name: "โปรไฟล์", exact: true }).locator("img"),
  ).toBeVisible();
  expect(uploads).toBe(1);
});

test("profile saves display name, locked upload stays disabled and member admin route fails closed", async ({
  page,
}) => {
  await mockAccountSession(
    page,
    "00000000-0000-4000-8000-000000000001",
    "member_one",
  );
  let profile = {
    username: "member_one",
    displayName: "Member",
    avatarPath: null,
    role: "member",
    avatarUpload: false,
    announcement: "ยินดีต้อนรับ",
  };
  await page.route("**/rest/v1/rpc/my_profile", (route) =>
    route.fulfill({ json: profile }),
  );
  await page.route("**/rest/v1/rpc/save_my_profile", (route) => {
    expect(route.request().postDataJSON()).toEqual({
      p_display_name: "ชื่อใหม่",
      p_avatar_path: null,
    });
    profile = { ...profile, displayName: "ชื่อใหม่" };
    return route.fulfill({ json: profile });
  });
  await page.route("**/rest/v1/rpc/admin_settings", (route) =>
    route.fulfill({ status: 403, json: { code: "42501" } }),
  );
  await openProfile(page);
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByLabel("รูปโปรไฟล์", { exact: true })).toBeDisabled();
  await expect(page.getByLabel("รูปโปรไฟล์", { exact: true })).toBeHidden();
  const choosePhoto = page.getByRole("button", { name: "เลือกรูป", exact: true });
  await expect(choosePhoto).toBeDisabled();
  const pickerBounds = await choosePhoto.boundingBox();
  expect(pickerBounds!.width).toBeLessThanOrEqual(140);
  expect(pickerBounds!.height).toBeGreaterThanOrEqual(44);
  const dialogBounds = await page.getByRole("dialog").boundingBox();
  expect(dialogBounds!.width).toBeLessThanOrEqual(440);
  await expect(page.getByRole("link", { name: "จัดการแอป" })).toHaveCount(0);
  await page.getByLabel("ชื่อแสดงผล", { exact: true }).fill("ชื่อใหม่");
  await page.getByRole("button", { name: "บันทึกโปรไฟล์", exact: true }).click();
  await expect(page.getByText("บันทึกโปรไฟล์แล้ว", { exact: true })).toBeVisible();
  await page.screenshot({
    path: test.info().outputPath("profile.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "ปิดหน้าต่าง" }).click();
  const badge = page.getByRole("button", { name: "โปรไฟล์", exact: true });
  await expect(badge).toContainText("ชื่อใหม่");
  await expect(badge.locator("strong")).toHaveCSS(
    "color",
    "rgb(255, 255, 255)",
  );
  await expect(badge.locator("strong")).toHaveCSS("text-shadow", "none");
  await expect(badge).toContainText("Lv —");
  await expect(badge).toHaveAttribute("aria-expanded", "false");
  await page.setViewportSize({ width: 320, height: 800 });
  const bounds = await badge.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(320);
  expect(bounds!.height).toBeGreaterThanOrEqual(44);
  await page.screenshot({
    path: test.info().outputPath("profile-badge-320.png"),
    fullPage: true,
  });
  profile = {
    ...profile,
    displayName: "ชื่อผู้ใช้งานที่ยาวสำหรับทดสอบ".repeat(2).slice(0, 40),
  };
  await openProfile(page);
  await expect(page.getByLabel("ชื่อแสดงผล", { exact: true })).toHaveValue(
    profile.displayName,
  );
  await expect(page.getByRole("dialog").locator("strong")).toHaveCSS(
    "color",
    "rgb(255, 255, 255)",
  );
  await page.getByRole("button", { name: "ปิดหน้าต่าง" }).click();
  await expect(badge.locator("strong")).toHaveAttribute(
    "title",
    profile.displayName,
  );
  await expect(badge.locator("strong")).toHaveCSS("text-overflow", "ellipsis");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: test.info().outputPath("profile-badge-long-name-320.png"),
    fullPage: true,
  });
  await page.goto("/admin");
  await expect(page.locator("main").getByRole("alert")).toContainText("ไม่มีสิทธิ์");
  await expect(page.locator("main")).not.toContainText(
    /SQL|role|user_metadata|private\.|Supabase|00000000-0000/i,
  );
  await expect(page.locator("main pre")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "บันทึกการตั้งค่า" })).toHaveCount(
    0,
  );
  await page.route("**/rest/v1/rpc/admin_settings", (route) =>
    route.fulfill({ status: 404, json: { code: "PGRST202" } }),
  );
  await page.getByRole("button", { name: "ตรวจสิทธิ์อีกครั้ง" }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "บริการนี้ยังไม่พร้อม",
  );
  await expect(page.locator("main")).not.toContainText(
    /SQL|role|user_metadata|private\.|Supabase/i,
  );
});

test("admin settings save and stale revisions hide controls until reloaded", async ({
  page,
}) => {
  await mockAccountSession(
    page,
    "00000000-0000-4000-8000-000000000001",
    "admin_one",
  );
  let settings = { revision: 0, avatarUpload: true, announcement: "" };
  let writes = 0;
  await page.route("**/rest/v1/rpc/admin_settings", (route) =>
    route.fulfill({ json: settings }),
  );
  await page.route("**/rest/v1/rpc/save_admin_settings", (route) => {
    writes++;
    if (writes > 1)
      return route.fulfill({ status: 409, json: { code: "40001" } });
    expect(route.request().postDataJSON()).toEqual({
      p_revision: 0,
      p_avatar_upload: false,
      p_announcement: "ประกาศใหม่",
    });
    settings = { revision: 1, avatarUpload: false, announcement: "ประกาศใหม่" };
    return route.fulfill({ json: settings });
  });
  await page.goto("/admin");
  await page
    .getByRole("navigation", { name: "เมนูจัดการเว็บ" })
    .getByRole("button", { name: "ตั้งค่าเว็บ", exact: true })
    .click();
  await page.getByRole("checkbox").uncheck();
  await page.getByLabel("ประกาศถึงสมาชิก", { exact: true }).fill("ประกาศใหม่");
  await page.getByRole("button", { name: "บันทึกการตั้งค่า" }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "บันทึกแล้ว",
  );
  await page.screenshot({
    path: test.info().outputPath("admin.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "บันทึกการตั้งค่า" }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "โหลดใหม่",
  );
  await expect(page.getByRole("button", { name: "บันทึกการตั้งค่า" })).toHaveCount(
    0,
  );
});
