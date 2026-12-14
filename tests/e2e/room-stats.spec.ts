import { expect, test } from "@playwright/test";
import { mockAccountSession } from "./helpers/account";

test("lobby shows server creation count for the logged-in account across reloads", async ({
  page,
}) => {
  await page.route("**/rest/v1/rpc/my_room_creation_count", (route) => {
    expect(route.request().postDataJSON() ?? {}).toEqual({});
    return route.fulfill({ json: 7 });
  });
  await mockAccountSession(
    page,
    "00000000-0000-4000-8000-000000000001",
    "member_one",
  );
  const stat = page.getByRole("status", { name: "สถิติการสร้างห้อง" });
  await expect(stat).toContainText("7 ห้อง");
  await page.reload();
  await expect(stat).toContainText("7 ห้อง");
  await expect(
    page.getByRole("link", { name: "doomovie กลับหน้าแรก", exact: true }),
  ).toHaveAttribute("href", "/lobby");
  await page.setViewportSize({ width: 320, height: 800 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: test.info().outputPath("room-creation-count-320.png"),
    fullPage: true,
  });
});

test("unavailable creation history stays honest and does not block room entry", async ({
  page,
}) => {
  let ready = false;
  await page.route("**/rest/v1/rpc/my_room_creation_count", (route) =>
    route.fulfill(
      ready
        ? { json: 0 }
        : {
            status: 404,
            json: { code: "PGRST202", message: "private database error" },
          },
    ),
  );
  await mockAccountSession(
    page,
    "00000000-0000-4000-8000-000000000001",
    "member_one",
  );
  const stat = page.getByRole("status", { name: "สถิติการสร้างห้อง" });
  await expect(stat).toContainText("ยังดูสถิติไม่ได้");
  await expect(stat).not.toContainText("0 ห้อง");
  await expect(stat).not.toContainText("private database error");
  await expect(
    page.getByRole("button", { name: "สร้างห้อง", exact: true }),
  ).toBeEnabled();
  ready = true;
  await page.getByRole("button", { name: "ลองโหลดสถิติใหม่" }).click();
  await expect(stat).toContainText("0 ห้อง");
});
