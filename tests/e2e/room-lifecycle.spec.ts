import { expect, test } from "@playwright/test";
import { mockRoomSocket } from "./helpers/realtime";
import { mockAccountSession } from "./helpers/account";

test("LAN origin passes the real API origin gate without calling Supabase", async ({
  request,
}) => {
  const response = await request.post("/api/rooms", {
    headers: {
      host: "192.168.137.1:3000",
      origin: "http://192.168.137.1:3000",
    },
    data: { nickname: "แพรว" },
  });
  // Missing bearer must be rejected after the origin gate, without hosted access.
  expect(response.status()).toBe(401);
  expect(await response.json()).toEqual({ error: "กรุณาเข้าสู่ระบบก่อน" });
});

test("creates and reloads a real-route room using mocked Supabase, then leaves", async ({
  page,
}) => {
  // Exercise the popup-blocked fallback here; dedicated tests cover room windows.
  await page.addInitScript(() => {
    window.open = () => null;
  });
  const userId = "00000000-0000-4000-8000-000000000001";
  const socket = await mockRoomSocket(page);
  const now = new Date().toISOString();
  const room = {
    id: "00000000-0000-4000-8000-000000000002",
    code: "ABCDEFG2",
    host_id: userId,
    max_members: 5,
    host_only_control: true,
    state: {
      source: null,
      status: "paused",
      position: 0,
      anchorAt: Date.now(),
      rev: 0,
      by: userId,
    },
    channel_id: "00000000-0000-4000-8000-000000000003",
    created_at: now,
    updated_at: now,
  };
  let signIns = 0;
  let joins = 0;
  let leaves = 0;
  let heartbeats = 0;
  await page.clock.install();
  await page.route("**/auth/v1/signup", async (route) => {
    signIns++;
    await route.fulfill({
      json: {
        access_token: "mock-access-token",
        token_type: "bearer",
        expires_in: 3600,
        refresh_token: "mock-refresh-token",
        user: {
          id: userId,
          aud: "authenticated",
          role: "authenticated",
          app_metadata: {},
          user_metadata: {},
          created_at: now,
          is_anonymous: true,
        },
      },
    });
  });
  await page.route("**/api/rooms", (route) =>
    route.fulfill({ status: 201, json: { code: room.code } }),
  );
  await page.route("**/rest/v1/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/join_room")) {
      joins++;
      await route.fulfill({ json: room });
    } else if (url.pathname.endsWith("/leave_room")) {
      leaves++;
      await route.fulfill({ status: 204 });
    } else if (url.pathname.endsWith("/rooms"))
      await route.fulfill({ json: room });
    else if (url.pathname.endsWith("/room_members"))
      await route.fulfill({
        json: [
          {
            room_id: room.id,
            user_id: userId,
            nickname: "แพรว",
            can_play: false,
            joined_at: now,
            last_seen_at: now,
            left_at: null,
          },
        ],
      });
    else {
      if (url.pathname.endsWith("/heartbeat_room")) heartbeats++;
      await route.fulfill({ status: 204 });
    }
  });
  await mockAccountSession(page, userId, "praew");
  await page.getByRole("button", { name: "สร้างห้อง", exact: true }).click();
  await expect(page).toHaveURL(/\/room\/ABCDEFG2$/);
  await expect(
    page.getByRole("heading", { name: "ห้อง ABCDEFG2", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("คุณคือ praew")).toContainText("เจ้าของห้อง");
  // LAN HTTP lacks navigator.clipboard. The legacy fallback must still clean up.
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: undefined,
    });
    Object.defineProperty(document, "execCommand", {
      configurable: true,
      value: (command: string) => {
        const field = document.querySelector(
          'textarea[aria-label="ลิงก์เชิญชั่วคราว"]',
        );
        if (command !== "copy" || !(field instanceof HTMLTextAreaElement))
          return false;
        document.body.dataset.copiedInvite = field.value;
        return true;
      },
    });
  });
  await page.getByRole("button", { name: "คัดลอกลิงก์เชิญ", exact: true }).click();
  await expect(page.locator("body")).toHaveAttribute(
    "data-copied-invite",
    "http://127.0.0.1:3100/room/ABCDEFG2",
  );
  await expect(
    page.getByRole("status").filter({ hasText: "คัดลอกลิงก์แล้ว" }),
  ).toBeVisible();
  await expect(page.getByLabel("ลิงก์เชิญชั่วคราว")).toHaveCount(0);
  // If automatic methods are denied, show an accessible, selected manual link.
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async () => {
          throw new DOMException("Denied", "NotAllowedError");
        },
      },
    });
    Object.defineProperty(document, "execCommand", {
      configurable: true,
      value: () => false,
    });
  });
  await page.getByRole("button", { name: "คัดลอกลิงก์เชิญ", exact: true }).click();
  const invite = page.getByRole("dialog", { name: "ลิงก์เชิญเพื่อน" });
  await expect(invite).toBeVisible();
  const link = invite.getByLabel("ลิงก์เข้าห้อง");
  await expect(link).toHaveValue("http://127.0.0.1:3100/room/ABCDEFG2");
  await invite.getByRole("button", { name: "เลือกทั้งลิงก์" }).click();
  expect(
    await link.evaluate(
      (element) =>
        element instanceof HTMLInputElement &&
        element.selectionStart === 0 &&
        element.selectionEnd === element.value.length,
    ),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(invite).toHaveCount(0);
  await expect(
    page.getByRole("status").filter({ hasText: "เชื่อมต่อแล้ว" }),
  ).toBeVisible();
  socket.assertPrivate();
  await page
    .getByLabel("ข้อความแชท", { exact: true })
    .fill("<img src=x onerror=alert(1)>");
  await page.getByRole("button", { name: "ส่งข้อความ", exact: true }).click();
  await expect(page.getByRole("log")).toContainText(
    "<img src=x onerror=alert(1)>",
  );
  await expect(page.getByRole("log").locator("img")).toHaveCount(0);
  socket.broadcast({
    version: 1,
    id: "00000000-0000-4000-8000-000000000010",
    roomId: room.id,
    senderId: userId,
    text: "ข้อความจากอีกแท็บ",
  });
  await expect(page.getByRole("log")).toContainText("ข้อความจากอีกแท็บ");
  await page.getByLabel("ข้อความแชท", { exact: true }).fill("เก็บข้อความร่างไว้");
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(
    page.getByRole("status").filter({ hasText: "ออฟไลน์" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "ส่งข้อความ", exact: true }),
  ).toBeDisabled();
  await expect(page.getByLabel("ข้อความแชท", { exact: true })).toHaveValue(
    "เก็บข้อความร่างไว้",
  );
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(
    page.getByRole("status").filter({ hasText: "เชื่อมต่อแล้ว" }),
  ).toBeVisible();
  const stage = page.getByTestId("live-room-stage");
  await expect(stage).toBeVisible();
  await expect(
    page.getByRole("complementary", { name: "คนในห้อง", exact: true }),
  ).toContainText("คนในห้อง");
  const geometry = await stage.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return {
      transform: getComputedStyle(element).transform,
      height: bounds.height,
      withinViewport: bounds.left >= 0 && bounds.right <= window.innerWidth,
      noPageOverflow: document.documentElement.scrollWidth <= window.innerWidth,
    };
  });
  expect(geometry.transform).toBe("none");
  expect(geometry.height).toBeGreaterThanOrEqual(200);
  expect(geometry.withinViewport).toBe(true);
  expect(geometry.noPageOverflow).toBe(true);
  await page.screenshot({
    path: test.info().outputPath("live-room.png"),
    fullPage: true,
  });
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "ห้อง ABCDEFG2", exact: true }),
  ).toBeVisible();
  expect(signIns).toBe(0);
  expect(joins).toBe(2);
  await expect(
    page.getByRole("status").filter({ hasText: "เชื่อมต่อแล้ว" }),
  ).toBeVisible();
  await expect(page.getByRole("log")).not.toContainText("ข้อความจากอีกแท็บ");
  room.channel_id = "00000000-0000-4000-8000-000000000099";
  const heartbeatBefore = heartbeats;
  await page.clock.fastForward(31_000);
  await expect.poll(() => heartbeats).toBe(heartbeatBefore + 1);
  await expect
    .poll(() => socket.joined.includes(`realtime:room:${room.channel_id}:chat`))
    .toBe(true);
  await expect
    .poll(() =>
      socket.joined.includes(`realtime:room:${room.channel_id}:state`),
    )
    .toBe(true);
  await expect(
    page.getByRole("status").filter({ hasText: "เชื่อมต่อแล้ว" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "ออกจากห้อง", exact: true }).click();
  await expect(page).toHaveURL(/\/lobby$/);
  expect(leaves).toBe(1);
});

test("invalid real room code never falls back to a demo", async ({ page }) => {
  await page.goto("/room/invalid");
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    "รหัสห้องไม่ถูกต้อง",
  );
  await expect(page.getByText("มิ้นต์", { exact: true })).toHaveCount(0);
});
