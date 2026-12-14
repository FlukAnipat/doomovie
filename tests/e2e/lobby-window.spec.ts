import { expect, test, type Page } from "@playwright/test";
import { mockAccountSession } from "./helpers/account";
import { mockRoomSocket } from "./helpers/realtime";
import { apiDouble } from "./helpers/youtube";

async function fixture(page: Page, playing = false) {
  const context = page.context();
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
      source: playing ? { provider: "youtube", ref: "abcdefghijk" } : null,
      status: playing ? "playing" : "paused",
      position: 0,
      anchorAt: Date.now(),
      rev: 0,
      by: id,
    },
  };
  const socket = await mockRoomSocket(context);
  await context.route("**/auth/v1/**", (route) => route.abort());
  await context.route("**/auth/v1/user*", (route) =>
    route.fulfill({
      json: {
        id,
        aud: "authenticated",
        role: "authenticated",
        is_anonymous: false,
        user_metadata: { username: "window_host" },
      },
    }),
  );
  await context.route("**/api/youtube/config", (route) =>
    route.fulfill({ json: { configured: false } }),
  );
  await context.route("https://www.youtube.com/**", (route) =>
    route.fulfill({ contentType: "application/javascript", body: apiDouble }),
  );
  await context.route("https://i.ytimg.com/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"/>',
    }),
  );
  await context.route("**/rest/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/rooms") || path.endsWith("/join_room"))
      return route.fulfill({ json: room });
    if (path.endsWith("/room_members"))
      return route.fulfill({
        json: [
          {
            user_id: id,
            room_id: room.id,
            nickname: "window_host",
            can_play: false,
            joined_at: now,
            last_seen_at: now,
            left_at: null,
          },
        ],
      });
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
    if (path.endsWith("/server_time"))
      return route.fulfill({ json: new Date().toISOString() });
    return route.fulfill({ status: 204 });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockAccountSession(page, id, "window_host");
  return { context, socket };
}

test("existing join gesture opens an authenticated visible room window and retains the lobby", async ({
  page,
}) => {
  const { socket } = await fixture(page, true);
  await page.getByLabel("รหัสห้อง", { exact: true }).fill("ABCDEFG2");
  const opened = page.waitForEvent("popup");
  await page.getByRole("button", { name: "เข้าร่วมห้อง", exact: true }).click();
  const roomWindow = await opened;
  try {
    await expect(roomWindow).toHaveURL(/\/room\/ABCDEFG2$/);
    await expect(
      roomWindow.getByRole("heading", { name: "ห้อง ABCDEFG2", exact: true }),
    ).toBeVisible();
    expect(await roomWindow.evaluate(() => window.opener === null)).toBe(true);
    await expect(page).toHaveURL(/\/lobby$/);
    await expect(page.getByRole("status")).toContainText(
      "เปิดห้องในหน้าต่างแยกแล้ว",
    );
    await expect(
      roomWindow.getByText("คุณคือ window_host", { exact: false }),
    ).toBeVisible();
    await expect(
      roomWindow.getByRole("status").filter({ hasText: "เชื่อมต่อแล้ว" }),
    ).toBeVisible();
    await expect(roomWindow.locator("iframe")).toHaveAttribute(
      "data-state",
      "playing",
    );
    await roomWindow.screenshot({
      path: test.info().outputPath("visible-room-window.png"),
      fullPage: false,
    });
    await page.screenshot({
      path: test.info().outputPath("lobby-window-notice.png"),
      fullPage: true,
    });
    socket.assertPrivate();
    // Changing tabs in the original browser must not create another window.
    await page.bringToFront();
    expect(page.context().pages()).toHaveLength(2);
    const work = await page.context().newPage();
    try {
      await work.goto("about:blank");
      await work.bringToFront();
      expect(await roomWindow.evaluate(() => document.visibilityState)).toBe(
        "visible",
      );
      await expect(roomWindow.locator("iframe")).toHaveAttribute(
        "data-state",
        "playing",
      );
      expect(
        await roomWindow.evaluate(
          () =>
            (window as unknown as { __youtubePlayers: unknown[] })
              .__youtubePlayers.length,
        ),
      ).toBe(1);
      await expect(page.locator("iframe")).toHaveCount(0);
    } finally {
      await work.close();
    }
  } finally {
    await roomWindow.close();
  }
});

test("create reserves a window before the asynchronous room request, then navigates it once", async ({
  page,
}) => {
  const { context } = await fixture(page);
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
  const opened = page.waitForEvent("popup");
  await page.getByRole("button", { name: "สร้างห้อง", exact: true }).click();
  const roomWindow = await opened;
  try {
    await expect(roomWindow.locator("body")).toContainText("กำลังเตรียมห้อง");
    expect(roomWindow.url()).toBe("about:blank");
    expect(await roomWindow.evaluate(() => window.opener === null)).toBe(true);
    release();
    await expect(roomWindow).toHaveURL(/\/room\/ABCDEFG2$/);
    await expect(
      roomWindow.getByRole("heading", { name: "ห้อง ABCDEFG2", exact: true }),
    ).toBeVisible();
    expect(creates).toBe(1);
    expect(context.pages()).toHaveLength(2);
    await expect(page).toHaveURL(/\/lobby$/);
  } finally {
    release();
    await roomWindow.close();
  }
});

test("failed room creation closes the pending window and leaves a retryable lobby", async ({
  page,
}) => {
  const { context } = await fixture(page);
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/rooms", async (route) => {
    await ready;
    await route.fulfill({ status: 500, json: { error: "failed" } });
  });
  const opened = page.waitForEvent("popup");
  await page.getByRole("button", { name: "สร้างห้อง", exact: true }).click();
  const roomWindow = await opened;
  const closed = roomWindow.waitForEvent("close");
  release();
  await closed;
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "สร้างห้องไม่สำเร็จ",
  );
  await expect(
    page.getByRole("button", { name: "สร้างห้อง", exact: true }),
  ).toBeEnabled();
  expect(context.pages()).toHaveLength(1);
  await expect(page).toHaveURL(/\/lobby$/);
});

test("blocked popups fall back to joining in the original tab without an extra player", async ({
  page,
}) => {
  const { context } = await fixture(page);
  await page.evaluate(() => {
    window.open = () => null;
  });
  await page.getByLabel("รหัสห้อง", { exact: true }).fill("ABCDEFG2");
  await page.getByRole("button", { name: "เข้าร่วมห้อง", exact: true }).click();
  await expect(page).toHaveURL(/\/room\/ABCDEFG2$/);
  await expect(
    page.getByRole("heading", { name: "ห้อง ABCDEFG2", exact: true }),
  ).toBeVisible();
  expect(context.pages()).toHaveLength(1);
});

test("closing a pending creation window falls back to the original tab when the room is ready", async ({
  page,
}) => {
  const { context } = await fixture(page);
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/rooms", async (route) => {
    await ready;
    await route.fulfill({ status: 201, json: { code: "ABCDEFG2" } });
  });
  const opened = page.waitForEvent("popup");
  await page.getByRole("button", { name: "สร้างห้อง", exact: true }).click();
  const roomWindow = await opened;
  await roomWindow.close();
  release();
  await expect(page).toHaveURL(/\/room\/ABCDEFG2$/);
  await expect(
    page.getByRole("heading", { name: "ห้อง ABCDEFG2", exact: true }),
  ).toBeVisible();
  expect(context.pages()).toHaveLength(1);
});

test("mobile entry stays in its original tab and does not attempt a popup", async ({
  page,
}) => {
  const { context } = await fixture(page);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.evaluate(() => {
    window.open = () => {
      throw new Error("Mobile must not attempt a popup");
    };
  });
  await page.getByLabel("รหัสห้อง", { exact: true }).fill("ABCDEFG2");
  await page.getByRole("button", { name: "เข้าร่วมห้อง", exact: true }).click();
  await expect(page).toHaveURL(/\/room\/ABCDEFG2$/);
  await expect(
    page.getByRole("heading", { name: "ห้อง ABCDEFG2", exact: true }),
  ).toBeVisible();
  expect(context.pages()).toHaveLength(1);
});
