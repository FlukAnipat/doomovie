import { expect, test } from "@playwright/test";
import { mockAccountSession } from "./helpers/account";

test("reward dialogs have contained scrolling and fixed header/close actions across desktop and small phones", async ({
  page,
}) => {
  const data = {
    xp: 20,
    coins: 5,
    checkins: 1,
    level: 1,
    nextLevelXp: 100,
    day: "2026-12-14",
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
    equipped: { color: null, frame: null, effect: null },
    items: [
      {
        code: "color_mint",
        name: "ชื่อสีมิ้นต์",
        kind: "color",
        style: "mint",
        price: 100,
        minLevel: 1,
      },
      {
        code: "color_sky",
        name: "ชื่อสีฟ้า",
        kind: "color",
        style: "sky",
        price: 100,
        minLevel: 1,
      },
      {
        code: "color_violet",
        name: "ชื่อสีม่วง",
        kind: "color",
        style: "violet",
        price: 150,
        minLevel: 2,
      },
      {
        code: "effect_glow",
        name: "ประกายรอบชื่อ",
        kind: "effect",
        style: "glow",
        price: 250,
        minLevel: 3,
      },
      {
        code: "effect_shine",
        name: "แสงไล่บนชื่อ",
        kind: "effect",
        style: "shine",
        price: 300,
        minLevel: 5,
      },
      {
        code: "frame_mint",
        name: "กรอบมิ้นต์",
        kind: "frame",
        style: "mint",
        price: 200,
        minLevel: 3,
      },
      {
        code: "frame_gold",
        name: "กรอบทอง",
        kind: "frame",
        style: "gold",
        price: 300,
        minLevel: 5,
      },
    ].map((item) => ({ ...item, active: true, revision: 0, owned: false })),
    achievements: [
      ["first_checkin", "เริ่มต้นไปด้วยกัน", "checkins", 1],
      ["seven_checkins", "แวะมาทักทาย 7 วัน", "checkins", 7],
      ["thirty_checkins", "สมาชิกขาประจำ", "checkins", 30],
      ["level_five", "ก้าวสู่ระดับ 5", "level", 5],
      ["level_ten", "ก้าวสู่ระดับ 10", "level", 10],
    ].map(([code, name, metric, target]) => ({
      code,
      name,
      metric,
      target,
      xp: 20,
      coins: 5,
      itemCode: null,
      revision: 0,
      claimed: false,
    })),
    history: [],
  };
  await page.route("**/rest/v1/rpc/my_rewards", (route) =>
    route.fulfill({ json: data }),
  );
  await mockAccountSession(
    page,
    "00000000-0000-4000-8000-000000000001",
    "ui_rewards",
  );
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 900 });
    for (const [key, name] of [
      ["daily", "ภารกิจประจำวัน"],
      ["achievements", "ความสำเร็จและรางวัล"],
      ["shop", "ร้านค้าของตกแต่ง"],
      ["wallet", "เหรียญและสถิติ"],
    ] as const) {
      await page.getByRole("button", { name: "โปรไฟล์", exact: true }).click();
      await page.getByRole("menuitem", { name, exact: true }).click();
      const dialog = page.getByRole("dialog", { name, exact: true });
      await expect(dialog).toBeVisible();
      expect(
        await dialog.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          return (
            rect.x >= 0 &&
            rect.y >= 0 &&
            rect.right <= innerWidth + 1 &&
            rect.bottom <= innerHeight + 1 &&
            el.scrollWidth <= el.clientWidth + 1
          );
        }),
      ).toBe(true);
      await page.screenshot({
        path: test.info().outputPath(`rewards-${key}-${width}.png`),
        fullPage: false,
      });
      const content = dialog.getByLabel(`เนื้อหา${name}`, { exact: true });
      await content.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      await expect(
        dialog.getByRole("heading", { name, exact: true }),
      ).toBeInViewport();
      await expect(
        dialog.getByRole("button", { name: "ปิดหน้าต่าง" }),
      ).toBeInViewport();
      await dialog.getByRole("button", { name: "ปิดหน้าต่าง" }).click();
    }
  }
});
