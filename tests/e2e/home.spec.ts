import { expect, test } from "@playwright/test";

test("opens the Thai homepage and enters a demo room", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page).toHaveTitle("doomovie — ดูวิดีโอกับเพื่อน");
  await expect(page.locator("html")).toHaveAttribute("lang", "th");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "เข้าสู่ระบบ",
  );
  await page.getByRole("link", { name: "สำรวจห้องจำลอง" }).click();
  await expect(page).toHaveURL(/\/demo\/room\/DMV7K2/);
  await expect(page.getByRole("heading", { name: "คืนนี้ ดูด้วยกัน" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("validates login and opens the four-field registration page", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "เข้าสู่ระบบ", exact: true }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "กรอก Username",
  );
  await page.getByRole("link", { name: "สมัครสมาชิก", exact: true }).click();
  await expect(page.getByLabel("Username", { exact: true })).toBeVisible();
  await expect(page.getByLabel("อีเมล", { exact: true })).toBeVisible();
  await expect(page.getByLabel("รหัสผ่าน", { exact: true })).toHaveAttribute(
    "type",
    "password",
  );
  await expect(page.getByLabel("ยืนยันรหัสผ่าน", { exact: true })).toHaveAttribute(
    "type",
    "password",
  );
});
