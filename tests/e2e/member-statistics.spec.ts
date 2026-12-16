import { expect, test, type Page } from "@playwright/test";
import { mockAccountSession } from "./helpers/account";

async function account(page: Page, enabled = true) {
  await page.route("**/rest/v1/rpc/my_statistics_access", (route) =>
    route.fulfill({ json: { statistics: enabled, appTime: true } }),
  );
  await page.route("**/rest/v1/rpc/record_app_presence", (route) => {
    expect(route.request().postDataJSON() || {}).toEqual({});
    return route.fulfill({ status: 204 });
  });
  await mockAccountSession(
    page,
    "b2800000-0000-4000-8000-000000000001",
    "statistics_user",
  );
}
async function openStatistics(page: Page) {
  await page.getByRole("button", { name: "โปรไฟล์", exact: true }).click();
  await page.getByRole("menuitem", { name: "สถิติสมาชิก", exact: true }).click();
  return page.getByRole("dialog", { name: "สถิติสมาชิก", exact: true });
}
const row = {
  displayName: "Fluk",
  self: true,
  seconds: 7200,
  songs: 3,
  genre: "ป๊อป",
  artist: "Artist",
};
test("statistics show real private avatars and equipped cosmetics, with safe fallbacks and batched signing", async ({
  page,
}) => {
  const first = "b3500000-0000-4000-8000-000000000001/avatar.webp";
  const broken = "b3500000-0000-4000-8000-000000000002/avatar.webp";
  let signing = 0;
  let reads = 0;
  await page.route("**/rest/v1/rpc/member_statistics", (route) => {
    reads++;
    return route.fulfill({
      json: {
        total: 3,
        items: [
          {
            ...row,
            presentation: {
              avatarPath: first,
              color: "mint",
              frame: "gold",
              effect: "glow",
              level: 5,
              progress: { xp: 800, levelStartXp: 700, nextLevelXp: 1000 },
            },
          },
          {
            ...row,
            displayName: "สมาชิกภาพเสีย",
            self: false,
            presentation: {
              avatarPath: broken,
              color: null,
              frame: null,
              effect: null,
              level: 1,
            },
          },
          {
            ...row,
            displayName: "สมาชิกข้อมูลรูปไม่ถูกต้อง",
            self: false,
            presentation: {
              avatarPath: "https://evil.test/avatar.png",
              color: "unsafe-style",
              frame: null,
              effect: null,
              level: 1,
            },
          },
        ],
      },
    });
  });
  await page.route("**/storage/v1/object/sign/avatars", (route) => {
    signing++;
    expect(route.request().postDataJSON()).toEqual({
      expiresIn: 120,
      paths: [first, broken],
    });
    return route.fulfill({
      json: [first, broken].map((path) => ({
        path,
        signedURL: `/object/sign/avatars/${path}?token=local-test-photo`,
      })),
    });
  });
  await page.route("**/storage/v1/object/sign/avatars/**", (route) => {
    if (route.request().url().includes(broken))
      return route.fulfill({ status: 404 });
    return route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#246b61"/><circle cx="40" cy="28" r="15" fill="#d7ece5"/><ellipse cx="40" cy="73" rx="28" ry="25" fill="#d7ece5"/></svg>',
    });
  });
  await account(page);
  const dialog = await openStatistics(page);
  const photo = dialog.getByRole("img", { name: "รูปโปรไฟล์ของ Fluk" });
  await expect(photo).toBeVisible();
  await expect
    .poll(() =>
      photo.evaluate((image) => (image as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0);
  const member = dialog.getByRole("listitem").filter({ hasText: "Fluk" });
  await expect(member.locator('[data-frame="gold"]')).toBeVisible();
  await expect(
    member.getByRole("heading", { name: "Fluk", exact: true }),
  ).toHaveAttribute("data-color", "mint");
  await expect(
    member.getByRole("heading", { name: "Fluk", exact: true }),
  ).toHaveAttribute("data-effect", "glow");
  await expect(member).toContainText("Lv. 5");
  await expect(member).toContainText("100 / 300 XP");
  await expect(member).toContainText("อีก 200 XP");
  await expect(member.getByRole("progressbar")).toHaveAttribute(
    "aria-valuenow",
    "33",
  );
  const rankBox = await member
    .getByLabel("อันดับ 1", { exact: true })
    .boundingBox();
  const avatarBox = await member.locator('[data-frame="gold"]').boundingBox();
  expect(rankBox!.x + rankBox!.width).toBeLessThanOrEqual(avatarBox!.x);
  const levelBox = await member
    .getByText("Lv. 5", { exact: true })
    .boundingBox();
  expect(levelBox!.y).toBeGreaterThanOrEqual(avatarBox!.y + avatarBox!.height);
  await expect(
    dialog.getByRole("img", { name: "รูปโปรไฟล์ของ สมาชิกภาพเสีย" }),
  ).toHaveCount(0);
  await expect(
    dialog.getByRole("heading", { name: "สมาชิกข้อมูลรูปไม่ถูกต้อง", exact: true }),
  ).toHaveCSS("color", "rgb(255, 255, 255)");
  const previous = reads;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(() => reads).toBeGreaterThan(previous);
  expect(signing).toBe(1);
  await dialog.screenshot({
    path: test.info().outputPath("statistics-member-presentation.png"),
  });
});
test("statistics open in-place, rank across pages, show completed-song frequency and save explicit preferences", async ({
  page,
}) => {
  let artist = "Artist";
  let locked = false;
  await page.route("**/rest/v1/rpc/member_statistics", (route) => {
    if (locked) return route.fulfill({ status: 403, json: { code: "42501" } });
    const offset = route.request().postDataJSON().p_offset;
    return route.fulfill({
      json: {
        total: 26,
        preferences: { genre: "ป๊อป", artist },
        items: [
          {
            ...row,
            displayName: offset ? "สมาชิกหน้าถัดไป" : "Fluk",
            self: !offset,
            artist,
            topSong: {
              videoId: "abcdefghijk",
              title: "เพลงที่เล่นจบบ่อย",
              days: 2,
            },
          },
        ],
      },
    });
  });
  await page.route("**/rest/v1/rpc/save_music_preferences", (route) => {
    expect(route.request().postDataJSON()).toEqual({
      p_genre: "ป๊อป",
      p_artist: "New Artist",
    });
    artist = "New Artist";
    return route.fulfill({ status: 204 });
  });
  await account(page);
  const url = page.url();
  const dialog = await openStatistics(page);
  await expect(page).toHaveURL(url);
  const members = dialog.getByRole("region", { name: "สถิติการใช้งานสมาชิก" });
  await expect(members).toContainText("Fluk");
  await expect(members).toContainText("2 ชม.");
  await expect(members).toContainText("3 เพลง");
  await expect(members.getByLabel("อันดับ 1", { exact: true })).toBeVisible();
  await expect(
    members.getByRole("link", { name: "เพลงที่เล่นจบบ่อย" }),
  ).toHaveAttribute("href", "https://www.youtube.com/watch?v=abcdefghijk");
  await expect(members).toContainText("2 วัน");
  await expect(members).not.toContainText("b2800000");
  await dialog.getByText("แก้ไขความชอบของฉัน", { exact: true }).click();
  await expect(page.getByLabel("ศิลปินที่ชอบ", { exact: true })).toHaveValue(
    "Artist",
  );
  await page.getByLabel("ศิลปินที่ชอบ", { exact: true }).fill("New Artist");
  await page.getByRole("button", { name: "บันทึกความชอบ", exact: true }).click();
  await expect(members).toContainText("New Artist");
  await page.getByRole("button", { name: "ถัดไป", exact: true }).click();
  await expect(members).toContainText("สมาชิกหน้าถัดไป");
  await expect(members.getByLabel("อันดับ 26", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "ก่อนหน้า", exact: true }).click();
  await expect(members).toContainText("Fluk");
  await dialog.getByRole("button", { name: "ปิดหน้าต่าง" }).click();
  locked = true;
  await openStatistics(page);
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "ไม่พร้อมใช้งานชั่วคราว",
  );
  await expect(members).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page).toHaveURL(url);
});

test("legacy missing preferences renders safely and malformed data has only a readable Thai error", async ({
  page,
}) => {
  let malformed = false;
  await page.route("**/rest/v1/rpc/member_statistics", (route) =>
    route.fulfill({
      json: malformed
        ? { total: 1, items: "broken" }
        : { total: 1, items: [row] },
    }),
  );
  await account(page);
  await openStatistics(page);
  const dialog = page.getByRole("dialog", { name: "สถิติสมาชิก" });
  await expect(dialog).toContainText("Fluk");
  await expect(dialog).not.toContainText("invalid_type");
  await expect(dialog.getByRole("button", { name: "บันทึกความชอบ" })).toHaveCount(
    0,
  );
  await dialog.getByRole("button", { name: "ปิดหน้าต่าง" }).click();
  malformed = true;
  await openStatistics(page);
  await expect(dialog.getByRole("alert")).toContainText(
    "รูปแบบข้อมูลสถิติไม่ตรงกับระบบ",
  );
  await expect(dialog).not.toContainText("expected");
  malformed = false;
  await dialog.getByRole("button", { name: "โหลดสถิติใหม่" }).click();
  await expect(dialog).toContainText("Fluk");
});

test("statistics modal fits narrow and landscape screens with the close button outside scrolling content", async ({
  page,
}) => {
  await page.route("**/rest/v1/rpc/member_statistics", (route) =>
    route.fulfill({
      json: {
        total: 25,
        preferences: { genre: "", artist: "" },
        items: Array.from({ length: 25 }, (_, i) => ({
          ...row,
          displayName: `สมาชิก ${i + 1} ที่มีชื่อยาวทดสอบหน้าจอ`,
        })),
      },
    }),
  );
  await account(page);
  await openStatistics(page);
  const dialog = page.getByRole("dialog", { name: "สถิติสมาชิก" });
  await expect(dialog).toContainText("สมาชิกทั้งหมด");
  for (const size of [
    { width: 320, height: 640 },
    { width: 844, height: 390 },
  ]) {
    await page.setViewportSize(size);
    const bounds = await dialog.boundingBox();
    expect(bounds!.width).toBeLessThanOrEqual(size.width);
    expect(bounds!.height).toBeLessThanOrEqual(size.height);
    await expect(
      dialog.getByRole("button", { name: "ปิดหน้าต่าง" }),
    ).toBeInViewport();
    expect(
      await dialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
  }
  await dialog.getByRole("button", { name: "ปิดหน้าต่าง" }).click();
  await expect(dialog).toHaveCount(0);
});

test("locked statistics cannot be opened from the menu and a legacy URL fails closed", async ({
  page,
}) => {
  await page.route("**/rest/v1/rpc/member_statistics", (route) =>
    route.fulfill({ status: 403, json: { code: "42501" } }),
  );
  await account(page, false);
  await page.getByRole("button", { name: "โปรไฟล์", exact: true }).click();
  await expect(
    page.getByRole("menuitem", { name: "สถิติสมาชิก", exact: true }),
  ).toBeDisabled();
  await page.goto("/statistics");
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "ไม่พร้อมใช้งานชั่วคราว",
  );
});
