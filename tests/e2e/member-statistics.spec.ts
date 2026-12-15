import { expect, test } from "@playwright/test";
import { mockAccountSession } from "./helpers/account";

test("statistics paginate all registered profiles without exposing IDs and preferences are explicitly editable", async ({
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
            displayName: offset ? "สมาชิกหน้าถัดไป" : "Fluk",
            self: !offset,
            seconds: 7200,
            songs: 3,
            genre: "ป๊อป",
            artist,
          },
        ],
      },
    });
  });
  await page.route("**/rest/v1/rpc/my_statistics_access", (route) =>
    route.fulfill({ json: { statistics: true, appTime: true } }),
  );
  await page.route("**/rest/v1/rpc/record_app_presence", (route) => {
    expect(route.request().postDataJSON() || {}).toEqual({});
    return route.fulfill({ status: 204 });
  });
  await page.route("**/rest/v1/rpc/save_music_preferences", (route) => {
    expect(route.request().postDataJSON()).toEqual({
      p_genre: "ป๊อป",
      p_artist: "New Artist",
    });
    artist = "New Artist";
    return route.fulfill({ status: 204 });
  });
  await mockAccountSession(
    page,
    "b2800000-0000-4000-8000-000000000001",
    "statistics_user",
  );
  await page.goto("/statistics");
  const table = page.getByRole("region", { name: "สถิติการใช้งานสมาชิก" });
  await expect(table).toContainText("Fluk");
  await expect(table).toContainText("2 ชม.");
  await expect(table).toContainText("3 เพลง");
  await expect(table).not.toContainText("b2800000");
  await expect(page.getByLabel("ศิลปินที่ชอบ", { exact: true })).toHaveValue(
    "Artist",
  );
  await page.getByLabel("ศิลปินที่ชอบ", { exact: true }).fill("New Artist");
  await page.getByRole("button", { name: "บันทึกความชอบ", exact: true }).click();
  await expect(table).toContainText("New Artist");
  await page.getByRole("button", { name: "ถัดไป", exact: true }).click();
  await expect(table).toContainText("สมาชิกหน้าถัดไป");
  await page.getByRole("button", { name: "ก่อนหน้า", exact: true }).click();
  await expect(table).toContainText("Fluk");
  locked = true;
  await page.reload();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "ไม่พร้อมใช้งานชั่วคราว",
  );
  await expect(table).toHaveCount(0);
});
