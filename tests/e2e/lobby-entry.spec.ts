import { expect, test, type Page } from "@playwright/test";
import { mockAccountSession } from "./helpers/account";
import { mockRoomSocket } from "./helpers/realtime";

async function fixture(page: Page) {
  await page.addInitScript(() => {
    window.open = () => {
      throw new Error("Room entry must not open a popup");
    };
  });
  const socket = await mockRoomSocket(page);
  const id = "00000000-0000-4000-8000-000000000001";
  const now = new Date().toISOString();
  const room = {
    id: "00000000-0000-4000-8000-000000000002",
    code: "ABCDEFG2",
    host_id: id,
    channel_id: "00000000-0000-4000-8000-000000000003",
    max_members: 5,
    host_only_control: true,
    created_at: now,
    updated_at: now,
    state: {
      source: null,
      status: "paused",
      position: 0,
      anchorAt: Date.now(),
      rev: 0,
      by: id,
    },
  };
  await page.route("**/api/youtube/config", (route) =>
    route.fulfill({ json: { configured: false } }),
  );
  await page.route("**/rest/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/rooms") || path.endsWith("/join_room"))
      return route.fulfill({ json: room });
    if (path.endsWith("/room_members"))
      return route.fulfill({
        json: [
          {
            user_id: id,
            room_id: room.id,
            nickname: "member_one",
            can_play: false,
            joined_at: now,
            last_seen_at: now,
            left_at: null,
          },
        ],
      });
    if (path.endsWith("/server_time"))
      return route.fulfill({ json: new Date().toISOString() });
    if (path.endsWith("/room_queue"))
      return route.fulfill({
        json: {
          applied: true,
          state: room.state,
          items: [],
          current: null,
          queueRev: 0,
        },
      });
    return route.fulfill({ status: 204 });
  });
  await mockAccountSession(page, id, "member_one");
  return socket;
}

test("joining uses the original tab on desktop and mobile without a popup attempt", async ({
  page,
}) => {
  const socket = await fixture(page);
  await page.getByLabel("รหัสห้อง", { exact: true }).fill("ABCDEFG2");
  await page.getByRole("button", { name: "เข้าร่วมห้อง", exact: true }).click();
  await expect(page).toHaveURL(/\/room\/ABCDEFG2$/);
  await expect(
    page.getByRole("heading", { name: "ห้อง ABCDEFG2", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "เชื่อมต่อแล้ว" }),
  ).toBeVisible();
  expect(page.context().pages()).toHaveLength(1);
  socket.assertPrivate();
});

test("asynchronous creation waits in the lobby then enters in the same tab exactly once", async ({
  page,
}) => {
  await fixture(page);
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  let creates = 0;
  await page.route("**/api/rooms", async (route) => {
    creates++;
    await ready;
    await route.fulfill({ status: 201, json: { code: "ABCDEFG2" } });
  });
  await page.getByRole("button", { name: "สร้างห้อง", exact: true }).click();
  try {
    await expect.poll(() => creates).toBe(1);
    await expect(page).toHaveURL(/\/lobby$/);
    await expect(
      page.getByRole("button", { name: "กำลังดำเนินการ…", exact: true }),
    ).toBeDisabled();
    expect(page.context().pages()).toHaveLength(1);
  } finally {
    release();
  }
  await expect(page).toHaveURL(/\/room\/ABCDEFG2$/);
  await expect(
    page.getByRole("heading", { name: "ห้อง ABCDEFG2", exact: true }),
  ).toBeVisible();
  expect(creates).toBe(1);
  expect(page.context().pages()).toHaveLength(1);
});

test("failed creation stays in the same lobby and allows retry without opening tabs", async ({
  page,
}) => {
  await fixture(page);
  let creates = 0;
  await page.route("**/api/rooms", (route) => {
    creates++;
    return route.fulfill(
      creates === 1
        ? { status: 500, json: { error: "failed" } }
        : { status: 201, json: { code: "ABCDEFG2" } },
    );
  });
  await page.getByRole("button", { name: "สร้างห้อง", exact: true }).click();
  await expect(
    page
      .locator("main")
      .getByRole("alert")
      .filter({ hasText: "สร้างห้องไม่สำเร็จ" }),
  ).toContainText("สร้างห้องไม่สำเร็จ");
  await expect(page).toHaveURL(/\/lobby$/);
  expect(page.context().pages()).toHaveLength(1);
  await page.getByRole("button", { name: "สร้างห้อง", exact: true }).click();
  await expect(page).toHaveURL(/\/room\/ABCDEFG2$/);
  expect(creates).toBe(2);
  expect(page.context().pages()).toHaveLength(1);
});
