import { expect, test } from "@playwright/test";
import { mockAccountSession } from "./helpers/account";

test("daily reward, achievement, confirmed purchase, owned cosmetics and ledger work across the four account menus", async ({
  page,
}) => {
  const item = {
    code: "color_mint",
    name: "ชื่อสีมิ้นต์",
    kind: "color",
    style: "mint",
    price: 5,
    minLevel: 1,
    active: true,
    revision: 0,
    owned: false,
  };
  const data = {
    xp: 0,
    coins: 0,
    checkins: 0,
    level: 1,
    nextLevelXp: 100,
    day: "2026-12-14",
    checkedIn: false,
    dailyXp: 20,
    dailyCoins: 5,
    access: {
      daily: true,
      achievements: true,
      shop: true,
      inventory: true,
      wallet: true,
    },
    equipped: { color: null as string | null, frame: null, effect: null },
    items: [item],
    achievements: [
      {
        code: "first_checkin",
        name: "เริ่มต้นไปด้วยกัน",
        metric: "checkins",
        target: 1,
        xp: 10,
        coins: 5,
        itemCode: null,
        revision: 0,
        claimed: false,
      },
    ],
    history: [] as {
      kind: string;
      label: string;
      xp: number;
      coins: number;
      createdAt: string;
    }[],
  };
  let purchases = 0;
  let failFirstCheckin = true;
  await page.route("**/rest/v1/rpc/my_daily_music_activity", (route) =>
    route.fulfill({
      json: {
        day: "2026-12-15",
        listened: 1,
        enqueued: 2,
        listenTarget: 3,
        enqueueTarget: 4,
      },
    }),
  );
  await page.route("**/rest/v1/rpc/my_profile", (route) =>
    route.fulfill({
      json: {
        username: "reward_user",
        displayName: "สมาชิก",
        avatarPath: null,
        role: "user",
        avatarUpload: true,
        announcement: "",
      },
    }),
  );
  await page.route("**/rest/v1/rpc/my_rewards", (route) =>
    route.fulfill({ json: data }),
  );
  await page.route("**/rest/v1/rpc/claim_daily_reward", (route) => {
    expect(route.request().postDataJSON() || {}).toEqual({});
    if (failFirstCheckin) {
      failFirstCheckin = false;
      return route.fulfill({ status: 503, json: { code: "unavailable" } });
    }
    if (!data.checkedIn) {
      data.checkedIn = true;
      data.coins += 5;
      data.xp += 20;
      data.checkins++;
      data.history.unshift({
        kind: "checkin",
        label: "เช็กอินประจำวัน",
        xp: 20,
        coins: 5,
        createdAt: new Date().toISOString(),
      });
    }
    return route.fulfill({ json: data });
  });
  await page.route("**/rest/v1/rpc/claim_reward_achievement", (route) => {
    data.achievements[0]!.claimed = true;
    data.coins += 5;
    data.xp += 10;
    return route.fulfill({ json: data });
  });
  await page.route("**/rest/v1/rpc/buy_cosmetic", (route) => {
    expect(route.request().postDataJSON()).toEqual({
      p_code: "color_mint",
      p_revision: 0,
    });
    purchases++;
    item.owned = true;
    data.coins -= 5;
    data.history.unshift({
      kind: "purchase",
      label: "ชื่อสีมิ้นต์",
      xp: 0,
      coins: -5,
      createdAt: new Date().toISOString(),
    });
    return route.fulfill({ json: data });
  });
  await page.route("**/rest/v1/rpc/equip_cosmetic", (route) => {
    data.equipped.color = route.request().postDataJSON().p_code;
    return route.fulfill({ json: data });
  });
  await mockAccountSession(
    page,
    "00000000-0000-4000-8000-000000000001",
    "reward_user",
  );
  async function open(name: string) {
    await page.getByRole("button", { name: "โปรไฟล์", exact: true }).click();
    await page.getByRole("menuitem", { name, exact: true }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
  }
  await page.getByRole("button", { name: "โปรไฟล์", exact: true }).click();
  await expect(page.getByTestId("checkin-reminder")).toBeVisible();
  await expect(page.getByTestId("daily-checkin-reminder")).toBeVisible();
  await page
    .getByRole("menuitem", { name: "ภารกิจประจำวัน", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  const missions = page.getByRole("region", { name: "ภารกิจเพลงประจำวัน" });
  await expect(missions).toContainText("เพิ่มเพลงเข้าคิวอย่างน้อย 4 เพลง");
  await expect(
    missions.getByRole("progressbar", { name: "ฟังเพลงอย่างน้อย 3 เพลง" }),
  ).toHaveAttribute("value", "1");
  await expect(missions).toContainText("ไม่มีเหรียญหรือ XP");
  // Opening or dismissing the missions does not acknowledge the check-in.
  await page.getByRole("button", { name: "ปิดหน้าต่าง" }).click();
  await expect(page.getByTestId("checkin-reminder")).toBeVisible();
  await open("ภารกิจประจำวัน");
  await page.getByRole("button", { name: "เช็กอินรับรางวัล" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
  await page.getByRole("button", { name: "ปิดหน้าต่าง" }).click();
  await expect(page.getByTestId("checkin-reminder")).toBeVisible();
  await open("ภารกิจประจำวัน");
  await page.getByRole("button", { name: "เช็กอินรับรางวัล" }).click();
  await expect(
    page.getByRole("button", { name: "รับรางวัลวันนี้แล้ว" }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "ปิดหน้าต่าง" }).click();
  await expect(page.getByTestId("checkin-reminder")).toHaveCount(0);
  await page.getByRole("button", { name: "โปรไฟล์", exact: true }).click();
  await expect(page.getByTestId("daily-checkin-reminder")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await open("ความสำเร็จและรางวัล");
  await page.getByRole("button", { name: "รับรางวัล", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "รับแล้ว", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "ปิดหน้าต่าง" }).click();
  await open("ร้านค้าของตกแต่ง");
  await page.getByRole("button", { name: "ซื้อของตกแต่ง" }).click();
  expect(purchases).toBe(0);
  await page.getByRole("button", { name: "ยืนยันซื้อ", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "มีแล้ว", exact: true }),
  ).toBeDisabled();
  expect(purchases).toBe(1);
  await page.getByRole("button", { name: "ของของฉัน", exact: true }).click();
  await page.getByRole("button", { name: "เลือกใช้", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "กำลังใช้", exact: true }),
  ).toBeDisabled();
  await page.setViewportSize({ width: 320, height: 900 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("button", { name: "ปิดหน้าต่าง" }).click();
  await open("เหรียญและสถิติ");
  await expect(page.getByRole("dialog")).toContainText("-5 เหรียญ");
  await expect(page.getByRole("dialog")).toContainText("เช็กอินสะสม 1 วัน");
});

test("locked account rewards stay dimmed and cannot be opened", async ({
  page,
}) => {
  await page.route("**/rest/v1/rpc/my_rewards", (route) =>
    route.fulfill({ status: 403, json: { code: "42501" } }),
  );
  await mockAccountSession(
    page,
    "00000000-0000-4000-8000-000000000001",
    "locked_user",
  );
  await page.getByRole("button", { name: "โปรไฟล์", exact: true }).click();
  for (const name of [
    "ภารกิจประจำวัน",
    "ความสำเร็จและรางวัล",
    "ร้านค้าของตกแต่ง",
    "เหรียญและสถิติ",
  ]) {
    await expect(
      page.getByRole("menuitem", { name: new RegExp(name) }),
    ).toBeDisabled();
  }
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
