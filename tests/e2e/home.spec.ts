import { expect, test } from "@playwright/test";

test("opens the Thai homepage and enters a demo room", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page).toHaveTitle("doomovie — ดูวิดีโอกับเพื่อน");
  await expect(page.locator("html")).toHaveAttribute("lang", "th");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("ความสุข");
  await page.getByRole("button", { name: "สร้างห้อง", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await page.getByLabel("ชื่อเล่นของคุณ").fill("แพรว");
  await page.getByRole("button", { name: "เข้าห้องจำลอง" }).click();
  await expect(page).toHaveURL(/\/room\/DMV7K2\?name=/);
  await expect(page.getByRole("heading", { name: "คืนนี้ ดูด้วยกัน" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("validates room code and nickname, closes dialog with Escape", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "เข้าห้อง", exact: true }).click();
  await expect(page.locator("#join-help")).toContainText("กรอกรหัส");
  await page.getByLabel("มีรหัสห้องจากเพื่อนแล้ว?").fill("dmv7k2");
  await page.getByRole("button", { name: "เข้าห้อง", exact: true }).click();
  await page.getByRole("button", { name: "เข้าห้องจำลอง" }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "กรอกชื่อเล่น",
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
