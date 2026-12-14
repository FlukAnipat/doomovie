import { expect, test, type Page } from "@playwright/test";

async function openChat(page: Page) {
  const trigger = page.getByRole("button", { name: /แชทกับเพื่อน/ });
  if (await trigger.isVisible()) await trigger.click();
}

test("shows readiness, marks self unavailable and keeps chat working safely", async ({
  page,
}) => {
  await page.goto("/demo/room/DMV7K2");
  await expect(
    page.getByRole("region", { name: "สรุปความพร้อมก่อนเริ่ม" }),
  ).toContainText("ดูได้ 3/4");
  await page.getByRole("button", { name: "ฉันดูไม่ได้", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "เพิ่มวิดีโอ", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "เล่นตัวอย่าง", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("region", { name: "สรุปความพร้อมก่อนเริ่ม" }),
  ).toContainText("ดูได้ 2/4");
  await page
    .getByRole("button", { name: "โหมดแชทอย่างเดียว", exact: true })
    .click();
  await expect(page.getByTestId("player-frame")).toHaveCount(0);
  await openChat(page);
  await page
    .getByRole("tab", { name: /คนในห้อง/ })
    .filter({ visible: true })
    .click();
  await expect(
    page.getByRole("tabpanel").filter({ visible: true }),
  ).toContainText("ดูไม่ได้");
  await page
    .getByRole("tab", { name: "แชท", exact: true })
    .filter({ visible: true })
    .click();
  await page
    .getByLabel("ข้อความแชท")
    .filter({ visible: true })
    .fill("<img src=x onerror=alert(1)>");
  await page
    .getByRole("button", { name: "ส่งข้อความ" })
    .filter({ visible: true })
    .click();
  const log = page.getByRole("log").filter({ visible: true });
  await expect(log).toContainText("<img src=x onerror=alert(1)>");
  await expect(log.locator("img")).toHaveCount(0);
});

test("source tabs, rights confirmation, external allowlist and local countdown", async ({
  page,
}) => {
  const mediaRequests: string[] = [];
  page.on("request", (request) => {
    if (/youtube|netflix|supabase/.test(new URL(request.url()).hostname))
      mediaRequests.push(request.url());
  });
  await page.goto("/demo/room/DMV7K2");
  await page.getByRole("button", { name: "เพิ่มวิดีโอ", exact: true }).click();
  await expect(page.getByRole("tablist", { name: "แหล่งวิดีโอ" })).toBeVisible();
  await page.getByRole("tab", { name: "YouTube", exact: true }).click();
  await expect(page.getByLabel("วางลิงก์วิดีโอ")).toBeVisible();
  await page.getByRole("tab", { name: "อัปโหลดไฟล์", exact: true }).click();
  await expect(page.getByText(/สูงสุด 50 MB/)).toBeVisible();
  await page.getByRole("tab", { name: "Netflix", exact: true }).click();
  await expect(
    page
      .getByRole("dialog")
      .getByRole("tabpanel", { name: "Netflix", exact: true }),
  ).toContainText("บริการนี้ยังไม่เปิดให้ใช้");
  await page
    .getByLabel("วางลิงก์วิดีโอ", { exact: true })
    .fill("https://netflix.com.evil.test/title/123");
  await page.getByRole("button", { name: "ตรวจลิงก์", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "ยืนยันสิทธิ์",
  );
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "ตรวจลิงก์", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "โหลดเข้าห้อง", exact: true }),
  ).toBeDisabled();
  await expect(page.getByRole("dialog").getByRole("status")).toContainText(
    "ต้องทดสอบการเล่น",
  );
  await page
    .getByLabel("วางลิงก์วิดีโอ", { exact: true })
    .fill("https://www.netflix.com/title/123");
  await page.getByRole("button", { name: "ตรวจลิงก์", exact: true }).click();
  await page.getByRole("button", { name: "โหลดเข้าห้อง", exact: true }).click();
  const external = page.getByRole("link", { name: "เปิดใน Netflix (แท็บใหม่)" });
  await expect(external).toHaveAttribute("target", "_blank");
  await expect(external).toHaveAttribute("rel", "noopener noreferrer");
  await expect(page.locator("iframe, video")).toHaveCount(0);
  await page.clock.install();
  await page.getByRole("button", { name: "นับถอยหลังเริ่มพร้อมกัน" }).click();
  await expect(page.locator(".countdown-overlay strong")).toHaveText("5");
  await page.clock.fastForward(5100);
  await expect(page.locator(".countdown-overlay strong")).toHaveText("0");
  await expect(page.getByText("เริ่มได้เลย! กดเล่นใน Netflix")).toBeVisible();
  await page.getByRole("button", { name: "ปิดตัวนับถอยหลัง" }).click();
  expect(mediaRequests).toEqual([]);
});

test("theater mode and host-only control have usable controls", async ({
  page,
}) => {
  await page.goto("/demo/room/DMV7K2");
  await page
    .getByRole("button", { name: "โหมดโรงภาพยนตร์", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "ออกจากโหมดโรงภาพยนตร์" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: /แชทกับเพื่อน/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "ตั้งค่าห้อง" }).click();
  await page.getByRole("switch", { name: /จำลองเป็นเจ้าของห้อง/ }).uncheck();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "เล่นตัวอย่าง", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("region", { name: "สรุปความพร้อมก่อนเริ่ม" }),
  ).toHaveCount(0);
});

test("all UI states are accessible and recover locally", async ({ page }) => {
  await page.goto("/demo/room/DMV7K2?view=empty");
  await expect(
    page.getByRole("heading", { name: "ที่นั่งพร้อมแล้ว เหลือแค่วิดีโอ" }),
  ).toBeVisible();
  await page.getByLabel("ลองเปลี่ยนสถานะ").selectOption("loading");
  await expect(page.getByTestId("player-frame")).toHaveAttribute(
    "aria-busy",
    "true",
  );
  await expect(page.getByText("กำลังเตรียมห้องและโหลดวิดีโอ…")).toBeVisible();
  await page.getByLabel("ลองเปลี่ยนสถานะ").selectOption("error");
  await expect(page.getByText("โหลดวิดีโอไม่ได้", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "ลองโหลดใหม่", exact: true }).click();
  await page.getByLabel("ลองเปลี่ยนสถานะ").selectOption("reconnecting");
  await expect(page.getByRole("button", { name: "เล่นตัวอย่าง" })).toBeDisabled();
  await page.getByRole("button", { name: "ลองเชื่อมต่อใหม่" }).click();
  await expect(page.getByRole("button", { name: "เล่นตัวอย่าง" })).toBeEnabled();
  await page.getByLabel("ลองเปลี่ยนสถานะ").selectOption("offline");
  await expect(page.getByText("ขาดการเชื่อมต่อ กรุณาตรวจอินเทอร์เน็ต")).toBeVisible();
});

for (const width of [360, 768, 1024, 1440, 1920]) {
  test(`home and room fit ${width}px with stable player dimensions`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const path of ["/", "/demo/room/DMV7K2"]) {
      await page.goto(path);
      await page.evaluate(() => document.fonts.ready);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      if (width === 360 || width === 1440) {
        await page.screenshot({
          path: testInfo.outputPath(
            `${path === "/" ? "home" : "room"}-${width}.png`,
          ),
          fullPage: true,
        });
      }
    }
    const before = await page.getByTestId("player-frame").boundingBox();
    expect(before).not.toBeNull();
    if (before)
      expect(Math.abs(before.width / before.height - 16 / 9)).toBeLessThan(
        0.02,
      );
    await page.getByLabel("ลองเปลี่ยนสถานะ").selectOption("loading");
    const after = await page.getByTestId("player-frame").boundingBox();
    expect(after?.height).toBe(before?.height);
    expect(after?.y).toBe(before?.y);
  });
}

test("dialog traps focus, tabs support keyboard, and theme text meets AA", async ({
  page,
}) => {
  await page.goto("/demo/room/DMV7K2");
  const contrasts = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    const luminance = (token: string) => {
      const hex = style.getPropertyValue(token).trim().replace("#", "");
      const channels = [0, 2, 4].map((offset) => {
        const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;
        return value <= 0.04045
          ? value / 12.92
          : ((value + 0.055) / 1.055) ** 2.4;
      });
      return (
        (channels[0] ?? 0) * 0.2126 +
        (channels[1] ?? 0) * 0.7152 +
        (channels[2] ?? 0) * 0.0722
      );
    };
    return ["--background", "--card"].flatMap((background) =>
      [
        "--foreground",
        "--muted-foreground",
        "--primary",
        "--success",
        "--destructive",
      ].map((text) => {
        const a = luminance(background);
        const b = luminance(text);
        return {
          text,
          background,
          ratio: (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05),
        };
      }),
    );
  });
  for (const contrast of contrasts)
    expect(
      contrast.ratio,
      `${contrast.text} on ${contrast.background}`,
    ).toBeGreaterThanOrEqual(4.5);
  await page.getByRole("button", { name: "เพิ่มวิดีโอ", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  for (let index = 0; index < 12; index++) {
    await page.keyboard.press("Tab");
    await expect
      .poll(() => dialog.evaluate((el) => el.contains(document.activeElement)))
      .toBe(true);
  }
  await dialog.getByRole("tab", { name: "ลิงก์อื่น ๆ", exact: true }).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(
    dialog.getByRole("tab", { name: "YouTube", exact: true }),
  ).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "เพิ่มวิดีโอ", exact: true }),
  ).toBeFocused();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByLabel("ลองเปลี่ยนสถานะ").selectOption("loading");
  expect(
    await page
      .locator(".skeleton-circle")
      .evaluate((el) => getComputedStyle(el).animationName),
  ).toBe("none");
});
