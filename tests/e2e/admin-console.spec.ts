import { expect, test } from "@playwright/test";
import { mockAccountSession } from "./helpers/account";

const self = "00000000-0000-4000-8000-000000000001";
const target = "00000000-0000-4000-8000-000000000002";
test("app management includes every source menu with persisted URL and Netflix policies and honest availability", async ({
  page,
}) => {
  const policies = ["youtube", "netflix", "links", "uploads", "movies"].map(
    (key) => ({
      key,
      locked: ["netflix", "uploads"].includes(key),
      revision: 0,
      available: !["netflix", "uploads"].includes(key),
    }),
  );
  await page.route("**/rest/v1/rpc/admin_source_access", (route) =>
    route.fulfill({ json: policies }),
  );
  await page.route("**/rest/v1/rpc/my_source_access", (route) =>
    route.fulfill({
      json: Object.fromEntries(
        policies.map((item) => [item.key, !item.locked]),
      ),
    }),
  );
  let writes = 0;
  await page.route("**/rest/v1/rpc/save_admin_source_access", (route) => {
    const input = route.request().postDataJSON();
    const item = policies.find((item) => item.key === input.p_key)!;
    expect(input.p_revision).toBe(item.revision);
    item.locked = input.p_locked;
    item.revision++;
    writes++;
    return route.fulfill({ json: policies });
  });
  await consoleFixture(page);
  const nav = page.getByRole("navigation", { name: "เมนูจัดการเว็บ" });
  for (const name of [
    "YouTube",
    "Netflix",
    "URL / ลิงก์วิดีโอ",
    "อัปโหลดวิดีโอ",
    "ข้อมูลภาพยนตร์",
  ]) {
    await nav.getByRole("button", { name, exact: true }).click();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
  }
  await nav.getByRole("button", { name: "URL / ลิงก์วิดีโอ", exact: true }).click();
  await page.getByRole("button", { name: "ล็อกบริการ", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("ล็อกบริการแล้ว ทุกบัญชี");
  await nav.getByRole("button", { name: "Netflix", exact: true }).click();
  await page.getByRole("button", { name: "ปลดล็อกบริการ", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("ตอนนี้ยังไม่รองรับ");
  await expect(
    page.getByRole("region", { name: "จัดการ Netflix", exact: true }),
  ).toContainText("ยังไม่รองรับการเล่นหรือซิงก์");
  await page.setViewportSize({ width: 320, height: 900 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: test.info().outputPath("admin-netflix-320.png"),
    fullPage: true,
  });
  expect(writes).toBe(2);
  for (const viewport of [
    { width: 320, height: 640 },
    { width: 844, height: 390 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    const menu = page.getByRole("navigation", { name: "เมนูจัดการเว็บ" });
    expect(
      await menu.evaluate(
        (element) => element.scrollWidth <= element.clientWidth + 1,
      ),
    ).toBe(true);
    await expect(
      menu.getByRole("button", { name: "YouTube", exact: true }),
    ).toBeVisible();
  }
});
test("screen administration diagnoses a missing policy and restores it locked before explicit unlock", async ({
  page,
}) => {
  const policies: {
    key: string;
    locked: boolean;
    revision: number;
    available: boolean;
  }[] = [];
  await page.route("**/rest/v1/rpc/admin_source_access", (route) =>
    route.fulfill({ json: policies }),
  );
  await page.route("**/rest/v1/rpc/admin_screen_readiness", (route) =>
    route.fulfill({
      json: {
        policyPresent: policies.length > 0,
        signalingReady: true,
        statusReady: true,
      },
    }),
  );
  await page.route("**/rest/v1/rpc/restore_screen_policy", (route) => {
    policies.push({
      key: "screen",
      locked: true,
      revision: 0,
      available: true,
    });
    return route.fulfill({ json: policies });
  });
  await page.route("**/rest/v1/rpc/my_source_access", (route) =>
    route.fulfill({ json: { screen: !policies[0]?.locked } }),
  );
  await page.route("**/rest/v1/rpc/save_admin_source_access", (route) => {
    const input = route.request().postDataJSON();
    expect(input).toEqual({ p_key: "screen", p_revision: 0, p_locked: false });
    policies[0]!.locked = false;
    policies[0]!.revision++;
    return route.fulfill({ json: policies });
  });
  await consoleFixture(page);
  await page
    .getByRole("navigation", { name: "เมนูจัดการเว็บ" })
    .getByRole("button", { name: "แชร์จอ", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "ยังเปิดใช้งานไม่ได้", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "เตรียมการตั้งค่าแชร์จอ", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "ปลดล็อกบริการ", exact: true }),
  ).toBeEnabled();
  expect(policies[0]!.locked).toBe(true);
  await page.getByRole("button", { name: "ปลดล็อกบริการ", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "เปิดบริการสำหรับสมาชิกแล้ว" }),
  ).toBeVisible();
});

test("screen setup diagnoses an old whitelist without retrying a doomed restore or changing other locks", async ({
  page,
}) => {
  await page.route("**/rest/v1/rpc/admin_source_access", (route) =>
    route.fulfill({
      json: [{ key: "youtube", locked: false, revision: 7, available: true }],
    }),
  );
  await page.route("**/rest/v1/rpc/admin_screen_readiness", (route) =>
    route.fulfill({
      json: {
        policyPresent: false,
        policyCompatible: false,
        signalingReady: true,
        statusReady: true,
      },
    }),
  );
  let restores = 0;
  await page.route("**/rest/v1/rpc/restore_screen_policy", (route) => {
    restores++;
    return route.fulfill({ status: 400, json: { code: "23514" } });
  });
  await consoleFixture(page);
  await page
    .getByRole("navigation", { name: "เมนูจัดการเว็บ" })
    .getByRole("button", { name: "แชร์จอ", exact: true })
    .click();
  const panel = page.getByRole("region", { name: "จัดการ แชร์จอ", exact: true });
  await expect(panel).toContainText("โครงสร้างการตั้งค่าแชร์จอยังเป็นรุ่นเก่า");
  await expect(
    page.getByRole("button", { name: "เตรียมการตั้งค่าแชร์จอ", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "ยังเปิดใช้งานไม่ได้", exact: true }),
  ).toBeDisabled();
  expect(restores).toBe(0);
});

test("admin saves manual feature locks without pretending unimplemented services work and can enter room tools", async ({
  page,
}) => {
  let revision = 0;
  let locked = true;
  const features = () =>
    ["checkin", "app_time", "levels", "shop", "inventory", "leaderboard"].map(
      (key) => ({
        key,
        revision: key === "shop" ? revision : 0,
        locked: key === "shop" ? locked : true,
        available: false,
      }),
    );
  await page.route("**/rest/v1/rpc/admin_feature_access", (route) =>
    route.fulfill({ json: features() }),
  );
  await page.route("**/rest/v1/rpc/save_admin_feature_access", (route) => {
    expect(route.request().postDataJSON()).toEqual({
      p_key: "shop",
      p_revision: revision,
      p_locked: !locked,
    });
    revision++;
    locked = !locked;
    return route.fulfill({ json: features() });
  });
  await page.route("**/rest/v1/rpc/my_room_stats", (route) =>
    route.fulfill({ json: { roomsCreated: 0 } }),
  );
  await page.route("**/rest/v1/rpc/my_owned_rooms", (route) =>
    route.fulfill({ json: { items: [], hasMore: false } }),
  );
  await consoleFixture(page);
  await page
    .getByRole("navigation", { name: "เมนูจัดการเว็บ" })
    .getByRole("button", { name: /ภารกิจและร้านค้า/ })
    .click();
  await page.getByRole("button", { name: "ปลดล็อกร้านค้า", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("ตอนนี้ยังไม่เปิดบริการ");
  await page.getByRole("button", { name: "ล็อกร้านค้า", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("ล็อก ร้านค้า");
  await page.getByRole("button", { name: "ใช้งานห้อง", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/rooms$/);
  await expect(
    page.getByRole("button", { name: "สร้างห้อง", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "กลับแผงจัดการเว็บ" }).click();
  await expect(page).toHaveURL(/\/admin$/);
});
async function consoleFixture(page: import("@playwright/test").Page) {
  let settings = {
    revision: 0,
    avatarUpload: true,
    announcement: "",
    youtubeSearch: true,
    movieSearch: true,
  };
  await page.route("**/rest/v1/rpc/my_profile", (route) =>
    route.fulfill({
      json: {
        username: "admin",
        displayName: "Personal display name",
        avatarPath: null,
        role: "admin",
        avatarUpload: true,
        announcement: "",
      },
    }),
  );
  await page.route("**/rest/v1/rpc/admin_settings", (route) =>
    route.fulfill({ json: settings }),
  );
  await page.route("**/rest/v1/rpc/admin_overview", (route) =>
    route.fulfill({
      json: {
        accounts: 35,
        rooms: 12,
        online: 2,
        admins: 1,
        updatedAt: new Date().toISOString(),
      },
    }),
  );
  await page.route("**/rest/v1/rpc/save_app_management", (route) => {
    const input = route.request().postDataJSON();
    expect(input.p_revision).toBe(settings.revision);
    settings = {
      revision: settings.revision + 1,
      avatarUpload: input.p_avatar_upload,
      announcement: input.p_announcement,
      youtubeSearch: input.p_youtube_search,
      movieSearch: input.p_movie_search,
    };
    return route.fulfill({ json: settings });
  });
  await mockAccountSession(page, self, "admin", false, "/admin");
}

test("dedicated console has real overview, no personal-name editor, responsive sections and feature settings", async ({
  page,
}) => {
  await consoleFixture(page);
  await expect(
    page.getByRole("heading", { name: "จัดการแอป", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("35", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Personal display name", { exact: true }),
  ).toHaveCount(0);
  await expect(page.getByLabel("ชื่อแสดงผล", { exact: true })).toHaveCount(0);
  const nav = page.getByRole("navigation", { name: "เมนูจัดการเว็บ" });
  for (const width of [1440, 320]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`admin-overview-${width}.png`),
      fullPage: true,
    });
  }
  await nav.getByRole("button", { name: "ตั้งค่าเว็บ", exact: true }).click();
  await page
    .getByLabel("ประกาศถึงสมาชิก", { exact: true })
    .fill("ยินดีต้อนรับสมาชิกทุกคน");
  await page.getByRole("button", { name: "บันทึกการตั้งค่า", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "บันทึกแล้ว",
  );
  await nav.getByRole("button", { name: "ฟังก์ชัน", exact: true }).click();
  await page
    .getByRole("checkbox", { name: "ค้นหาเพลงผ่าน YouTube", exact: true })
    .uncheck();
  await page
    .getByRole("checkbox", { name: "ข้อมูลภาพยนตร์", exact: true })
    .uncheck();
  await page.getByRole("button", { name: "บันทึกการตั้งค่า", exact: true }).click();
  await expect(
    page.getByRole("checkbox", { name: "ค้นหาเพลงผ่าน YouTube", exact: true }),
  ).not.toBeChecked();
  await expect(
    page.getByRole("checkbox", { name: "ข้อมูลภาพยนตร์", exact: true }),
  ).not.toBeChecked();
  await expect(page.getByRole("main")).not.toContainText(
    /SQL|user_metadata|RPC|SUPABASE_SECRET_KEY/,
  );
  await page.screenshot({
    path: test.info().outputPath("admin-features-320.png"),
    fullPage: true,
  });
});

test("admin edits player coins and level through XP with confirmation and stale-write protection", async ({
  page,
}) => {
  let values = {
    displayName: "สมาชิก",
    coins: 50,
    xp: 20,
    checkins: 1,
    genre: "",
    artist: "",
  };
  let writes = 0;
  let stale = true;
  await page.route("**/rest/v1/rpc/admin_accounts", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: target,
            username: "member_one",
            role: "user",
            createdAt: new Date().toISOString(),
            rooms: 0,
          },
        ],
        total: 1,
        page: 1,
      },
    }),
  );
  await page.route("**/rest/v1/rpc/admin_member_details", (route) =>
    route.fulfill({
      json: {
        values,
        level: 1,
        levelBase: 100,
        levelStep: 50,
      },
    }),
  );
  await page.route("**/rest/v1/rpc/admin_save_member_details", (route) => {
    writes++;
    const input = route.request().postDataJSON();
    expect(input.p_user_id).toBe(target);
    expect(input.p_expected).toEqual(values);
    expect(input.p_values.coins).toBe(500);
    expect(input.p_values.xp).toBe(250);
    expect(input.p_reason).toBe("แก้ไขตามคำขอสมาชิก");
    if (stale) return route.fulfill({ status: 409, json: { code: "40001" } });
    values = input.p_values;
    return route.fulfill({
      json: { values, level: 3, levelBase: 100, levelStep: 50 },
    });
  });
  await consoleFixture(page);
  await page
    .getByRole("navigation", { name: "เมนูจัดการเว็บ" })
    .getByRole("button", { name: "สมาชิก", exact: true })
    .click();
  await page.getByRole("button", { name: "แก้ไขผู้เล่น", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "แก้ไขสมาชิก @member_one" });
  await expect(dialog.getByLabel("เหรียญ", { exact: true })).toHaveValue("50");
  await dialog.getByLabel("เหรียญ", { exact: true }).fill("500");
  await dialog.getByLabel("Level", { exact: true }).fill("3");
  await expect(dialog.getByLabel("XP สะสม", { exact: true })).toHaveValue(
    "250",
  );
  await dialog
    .getByLabel("เหตุผลการแก้ไข", { exact: true })
    .fill("แก้ไขตามคำขอสมาชิก");
  await dialog.getByRole("button", { name: "ตรวจสอบก่อนบันทึก" }).click();
  expect(writes).toBe(0);
  await dialog.getByRole("button", { name: "ยืนยันบันทึกข้อมูลสมาชิก" }).click();
  await expect(dialog.getByRole("alert")).toContainText("ข้อมูลเปลี่ยนแล้ว");
  stale = false;
  await dialog.getByRole("button", { name: "ยืนยันบันทึกข้อมูลสมาชิก" }).click();
  await expect(dialog).toContainText("บันทึกข้อมูลและประวัติการแก้ไขแล้ว");
  expect(writes).toBe(2);
});

test("console searches members and confirms role changes without editing its own privilege or exposing private data", async ({
  page,
}) => {
  let targetRole = "user";
  let writes = 0;
  await page.route("**/rest/v1/rpc/admin_accounts", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: self,
            username: "admin",
            role: "admin",
            createdAt: new Date().toISOString(),
            rooms: 0,
          },
          {
            id: target,
            username: "member_one",
            role: targetRole,
            createdAt: new Date().toISOString(),
            rooms: 2,
          },
        ],
        total: 2,
        page: 1,
      },
    }),
  );
  await page.route("**/rest/v1/rpc/admin_set_account_role", (route) => {
    writes++;
    expect(route.request().postDataJSON()).toEqual({
      p_user_id: target,
      p_expected_role: "user",
      p_role: "admin",
    });
    targetRole = "admin";
    return route.fulfill({ json: true });
  });
  await page.route("**/rest/v1/rpc/admin_rooms", (route) =>
    route.fulfill({
      json: {
        items: [
          {
            id: target,
            code: "ABCDEFG2",
            title: "ห้องของสมาชิก",
            owner: "member_one",
            members: 2,
            createdAt: new Date().toISOString(),
          },
        ],
        total: 1,
        page: 1,
      },
    }),
  );
  await consoleFixture(page);
  const nav = page.getByRole("navigation", { name: "เมนูจัดการเว็บ" });
  await nav.getByRole("button", { name: "สมาชิก", exact: true }).click();
  const memberRow = page
    .getByRole("listitem")
    .filter({ hasText: "@member_one" });
  await expect(
    page
      .getByRole("listitem")
      .filter({ hasText: "@admin" })
      .getByRole("button", { name: "เปลี่ยนสิทธิ์" }),
  ).toBeDisabled();
  await memberRow.getByRole("button", { name: "เปลี่ยนสิทธิ์" }).click();
  await page.getByLabel("สิทธิ์บัญชี", { exact: true }).selectOption("admin");
  await page.getByRole("button", { name: "ยืนยันเปลี่ยนสิทธิ์" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(memberRow).toContainText("ผู้ดูแล");
  expect(writes).toBe(1);
  await nav.getByRole("button", { name: "ห้อง", exact: true }).click();
  await expect(page.getByRole("region", { name: "รายการห้อง" })).toContainText(
    "ห้องของสมาชิก",
  );
  await expect(page.getByRole("region", { name: "รายการห้อง" })).toContainText(
    "2/5 คน",
  );
  await expect(page.getByRole("main")).not.toContainText(
    /email|password|private|00000000-0000/i,
  );
});
