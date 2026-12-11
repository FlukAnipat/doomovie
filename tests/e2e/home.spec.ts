import { expect, test } from "@playwright/test";

test("opens the Thai scaffold without browser errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));

  await page.goto("/");

  await expect(page).toHaveTitle("doomovie — ดูวิดีโอกับเพื่อน");
  await expect(page.locator("html")).toHaveAttribute("lang", "th");
  await expect(
    page.getByRole("heading", { name: "ดูวิดีโอกับเพื่อน พร้อมกัน" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "สร้างห้อง (ยังไม่เปิดใช้งาน)" }),
  ).toBeDisabled();
  const fitsViewport = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );
  expect(fitsViewport).toBe(true);
  expect(errors).toEqual([]);
});
