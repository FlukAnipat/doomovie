import { expect, test } from "@playwright/test";
import { mockAccountSession } from "./helpers/account";

const id = "00000000-0000-4000-8000-000000000001";
const firstRoom = {
  id: "00000000-0000-4000-8000-000000000002",
  code: "ABCDEFG2",
  title: "คืนฟังเพลง",
  hostOnlyControl: true,
  createdAt: "2026-12-14T08:00:00Z",
  revision: 0,
};

test("owner lists existing rooms, edits settings, cancels deletion and confirms deletion without lowering creation history", async ({
  page,
}) => {
  let rooms = [{ ...firstRoom }];
  let saves = 0,
    deletes = 0;
  await page.route("**/rest/v1/rpc/my_room_creation_count", (route) =>
    route.fulfill({ json: 7 }),
  );
  await page.route("**/rest/v1/rpc/my_owned_rooms", (route) => {
    expect(route.request().postDataJSON()).toEqual({ p_page: 1 });
    return route.fulfill({
      json: { items: rooms, total: rooms.length, page: 1 },
    });
  });
  await page.route("**/rest/v1/rpc/save_owned_room", (route) => {
    saves++;
    expect(route.request().postDataJSON()).toEqual({
      p_room_id: firstRoom.id,
      p_revision: 0,
      p_title: "ฟังเพลงกับเพื่อน",
      p_host_only: false,
    });
    rooms = [
      {
        ...firstRoom,
        title: "ฟังเพลงกับเพื่อน",
        hostOnlyControl: false,
        revision: 1,
      },
    ];
    return route.fulfill({ json: true });
  });
  await page.route("**/rest/v1/rpc/delete_owned_room", (route) => {
    deletes++;
    expect(route.request().postDataJSON()).toEqual({
      p_room_id: firstRoom.id,
      p_revision: 1,
    });
    rooms = [];
    return route.fulfill({ json: true });
  });
  await mockAccountSession(page, id, "room_owner");
  const list = page.getByRole("region", { name: "ห้องของฉัน", exact: true });
  await expect(list.getByRole("heading", { name: "คืนฟังเพลง" })).toBeVisible();
  await expect(
    list.getByRole("link", { name: "เข้าห้อง", exact: true }),
  ).toHaveAttribute("href", "/room/ABCDEFG2");
  await list.getByRole("button", { name: "แก้ไขห้อง คืนฟังเพลง" }).click();
  await page.getByLabel("ชื่อห้อง", { exact: true }).fill("ฟังเพลงกับเพื่อน");
  await page.getByRole("checkbox", { name: "ให้สมาชิกควบคุมการเล่นได้" }).check();
  await page.getByRole("button", { name: "บันทึกห้อง", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    list.getByRole("heading", { name: "ฟังเพลงกับเพื่อน" }),
  ).toBeVisible();
  expect(saves).toBe(1);
  await page.setViewportSize({ width: 320, height: 900 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: test.info().outputPath("owned-rooms-320.png"),
    fullPage: true,
  });
  await list.getByRole("button", { name: "ลบห้อง ฟังเพลงกับเพื่อน" }).click();
  await expect(page.getByRole("dialog")).toContainText("ไม่สามารถกู้คืนได้");
  await page.getByRole("button", { name: "ยกเลิก", exact: true }).click();
  expect(deletes).toBe(0);
  await list.getByRole("button", { name: "ลบห้อง ฟังเพลงกับเพื่อน" }).click();
  await page.getByRole("button", { name: "ยืนยันลบห้อง", exact: true }).click();
  await expect(list).toContainText("ยังไม่มีห้องของคุณ");
  expect(deletes).toBe(1);
  await expect(
    page.getByRole("status", { name: "สถิติการสร้างห้อง" }),
  ).toContainText("7 ห้อง");
  await page.reload();
  await expect(list).toContainText("ยังไม่มีห้องของคุณ");
  await expect(
    page.getByRole("status", { name: "สถิติการสร้างห้อง" }),
  ).toContainText("7 ห้อง");
});

test("stale edits and unauthorized deletes stay in the confirmation dialog with plain messages", async ({
  page,
}) => {
  await page.route("**/rest/v1/rpc/my_owned_rooms", (route) =>
    route.fulfill({ json: { items: [firstRoom], total: 1, page: 1 } }),
  );
  await page.route("**/rest/v1/rpc/save_owned_room", (route) =>
    route.fulfill({
      status: 409,
      json: { code: "40001", message: "private revision detail" },
    }),
  );
  await page.route("**/rest/v1/rpc/delete_owned_room", (route) =>
    route.fulfill({
      status: 403,
      json: { code: "42501", message: "private owner detail" },
    }),
  );
  await mockAccountSession(page, id, "room_owner");
  const list = page.getByRole("region", { name: "ห้องของฉัน", exact: true });
  await list.getByRole("button", { name: "แก้ไขห้อง คืนฟังเพลง" }).click();
  await page.getByRole("button", { name: "บันทึกห้อง", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "โหลดรายการใหม่",
  );
  await expect(page.getByRole("dialog")).not.toContainText(
    /SQL|RPC|revision|private/i,
  );
  await page.getByRole("button", { name: "ยกเลิก", exact: true }).click();
  await list.getByRole("button", { name: "ลบห้อง คืนฟังเพลง" }).click();
  await page.getByRole("button", { name: "ยืนยันลบห้อง", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "ห้องของตัวเอง",
  );
  await page.getByRole("button", { name: "ยกเลิก", exact: true }).click();
  await expect(list.getByRole("heading", { name: "คืนฟังเพลง" })).toBeVisible();
});

test("owned room pagination and unavailable service do not invent rooms", async ({
  page,
}) => {
  let unavailable = false;
  await page.route("**/rest/v1/rpc/my_owned_rooms", (route) => {
    if (unavailable)
      return route.fulfill({
        status: 404,
        json: { code: "PGRST202", message: "private database details" },
      });
    const pageNumber = route.request().postDataJSON().p_page;
    return route.fulfill({
      json: {
        items: [
          {
            ...firstRoom,
            title: pageNumber === 1 ? "ห้องหน้าแรก" : "ห้องหน้าถัดไป",
          },
        ],
        total: 13,
        page: pageNumber,
      },
    });
  });
  await mockAccountSession(page, id, "room_owner");
  const list = page.getByRole("region", { name: "ห้องของฉัน", exact: true });
  await expect(list).toContainText("ห้องหน้าแรก");
  await list.getByRole("button", { name: "ถัดไป", exact: true }).click();
  await expect(list).toContainText("ห้องหน้าถัดไป");
  unavailable = true;
  await list.getByRole("button", { name: "โหลดใหม่", exact: true }).click();
  await expect(list.getByRole("alert")).toContainText("โหลดห้องของคุณไม่สำเร็จ");
  await expect(list).not.toContainText(/PGRST|SQL|database|private/);
  await expect(
    list.getByRole("link", { name: "เข้าห้อง", exact: true }),
  ).toHaveCount(0);
});
