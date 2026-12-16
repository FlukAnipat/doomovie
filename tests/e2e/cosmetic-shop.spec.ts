import { expect, test } from "@playwright/test";
import { mockAccountSession } from "./helpers/account";

test("expanded shop previews, filters and buys cosmetics without charging for trying", async ({
  page,
}) => {
  const frames = [
    "aurora",
    "sunset",
    "ruby",
    "frost",
    "royal",
    "ember",
    "celestial",
    "prism",
  ];
  const colors = [
    "rose",
    "amber",
    "coral",
    "ice",
    "emerald",
    "midnight",
    "sunset",
    "aurora",
  ];
  const effects = [
    "aurora",
    "ripple",
    "frost",
    "ember",
    "starlight",
    "prism",
    "royal",
    "celestial",
  ];
  const data = {
    xp: 5000,
    coins: 5000,
    checkins: 1,
    level: 10,
    nextLevelXp: 6000,
    day: "2026-12-16",
    checkedIn: true,
    dailyXp: 20,
    dailyCoins: 5,
    access: {
      daily: true,
      achievements: true,
      shop: true,
      inventory: true,
      wallet: true,
    },
    equipped: {
      color: null as string | null,
      frame: null as string | null,
      effect: null as string | null,
    },
    items: [
      ...colors.map((style) => ({
        code: `color_${style}`,
        name: `สีชื่อ ${style}`,
        kind: "color",
        style,
      })),
      ...frames.map((style) => ({
        code: `frame_${style}`,
        name: `กรอบ ${style}`,
        kind: "frame",
        style,
      })),
      ...effects.map((style) => ({
        code: `effect_${style}`,
        name: `เอฟเฟกต์ ${style}`,
        kind: "effect",
        style,
      })),
    ].map((item) => ({
      ...item,
      price: 200,
      minLevel: 3,
      active: true,
      revision: 0,
      owned: false,
    })),
    achievements: [],
    history: [],
  };
  let purchases = 0;
  let equips = 0;
  await page.route("**/rest/v1/rpc/my_rewards", (route) =>
    route.fulfill({ json: data }),
  );
  await page.route("**/rest/v1/rpc/my_profile", (route) =>
    route.fulfill({
      json: {
        username: "cosmetic_user",
        displayName: "สมาชิกออโรร่า",
        avatarPath: null,
        role: "user",
        avatarUpload: true,
        announcement: "",
      },
    }),
  );
  await page.route("**/rest/v1/rpc/buy_cosmetic", (route) => {
    purchases++;
    expect(route.request().postDataJSON()).toEqual({
      p_code: "frame_royal",
      p_revision: 0,
    });
    data.items.find((item) => item.code === "frame_royal")!.owned = true;
    data.coins -= 200;
    return route.fulfill({ json: data });
  });
  await page.route("**/rest/v1/rpc/equip_cosmetic", (route) => {
    equips++;
    expect(route.request().postDataJSON()).toEqual({
      p_kind: "frame",
      p_code: "frame_royal",
    });
    data.equipped.frame = "frame_royal";
    return route.fulfill({ json: data });
  });
  await mockAccountSession(
    page,
    "b3800000-0000-4000-8000-000000000001",
    "cosmetic_user",
  );
  await page.getByRole("button", { name: "โปรไฟล์", exact: true }).click();
  await page
    .getByRole("menuitem", { name: "ร้านค้าของตกแต่ง", exact: true })
    .click();
  const dialog = page.getByRole("dialog", { name: "ร้านค้าของตกแต่ง" });
  const studio = dialog.getByRole("region", { name: "ห้องลองของตกแต่ง" });
  await expect(dialog.getByRole("article")).toHaveCount(24);
  await dialog
    .getByRole("button", { name: "ลอง กรอบ royal", exact: true })
    .click();
  await expect(studio).toContainText("กำลังลอง: กรอบ royal");
  await expect(studio).toContainText("สมาชิกออโรร่า");
  expect(purchases).toBe(0);
  expect(equips).toBe(0);
  await dialog
    .getByRole("group", { name: "ประเภทของตกแต่ง" })
    .getByRole("button", { name: "กรอบโปรไฟล์", exact: true })
    .click();
  await expect(dialog.getByRole("article")).toHaveCount(8);
  await dialog.getByLabel("ค้นหาของตกแต่ง", { exact: true }).fill("royal");
  await expect(dialog.getByRole("article")).toHaveCount(1);
  await dialog
    .getByRole("article")
    .getByRole("button", { name: "ซื้อของตกแต่ง" })
    .click();
  expect(purchases).toBe(0);
  await dialog.getByRole("button", { name: "ยืนยันซื้อ", exact: true }).click();
  await expect(dialog).toContainText("ซื้อของตกแต่งแล้ว");
  expect(purchases).toBe(1);
  await dialog.getByRole("button", { name: /^ของของฉัน/ }).click();
  await dialog.getByRole("button", { name: "เลือกใช้", exact: true }).click();
  await expect(
    dialog.getByRole("button", { name: "กำลังใช้", exact: true }),
  ).toBeDisabled();
  expect(equips).toBe(1);
  await expect(
    studio.locator('[class*="frame"][class*="royal"]'),
  ).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await dialog.getByRole("button", { name: "ร้านค้า", exact: true }).click();
  await dialog.getByLabel("ค้นหาของตกแต่ง", { exact: true }).fill("");
  await dialog
    .getByRole("group", { name: "ประเภทของตกแต่ง" })
    .getByRole("button", { name: "ทั้งหมด", exact: true })
    .click();
  for (const size of [
    { width: 320, height: 640 },
    { width: 844, height: 390 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(size);
    expect(
      await dialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    await expect(
      dialog.getByRole("button", { name: "ปิดหน้าต่าง" }),
    ).toBeInViewport();
  }
  await dialog.screenshot({
    path: test.info().outputPath("expanded-cosmetic-shop.png"),
  });
});
