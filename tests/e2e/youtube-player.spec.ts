import { expect, test, type Page } from "@playwright/test";
import { mockRoomSocket } from "./helpers/realtime";
import { mockAccountSession } from "./helpers/account";

import { apiDouble } from "./helpers/youtube";
import { queueDouble } from "./helpers/queue";
import { playbackStateSchema } from "@/lib/player/state";

test("YouTube direct queue, automatic connection, start time, host controls and viewer cleanup without remote media", async ({
  page,
  browser,
}) => {
  const host = "00000000-0000-4000-8000-000000000001";
  const guest = "00000000-0000-4000-8000-000000000002";
  const roomId = "00000000-0000-4000-8000-000000000003";
  const now = new Date().toISOString();
  const room = {
    id: roomId,
    code: "ABCDEFG2",
    channel_id: "00000000-0000-4000-8000-000000000004",
    host_id: host,
    host_only_control: true,
    max_members: 5,
    created_at: now,
    updated_at: now,
    state: playbackStateSchema.parse({
      source: null,
      status: "paused",
      position: 0,
      anchorAt: Date.now(),
      rev: 0,
      by: host,
    }),
  };
  const sockets: Awaited<ReturnType<typeof mockRoomSocket>>[] = [];
  let scripts = 0;
  let guestWrites = 0;
  let writes = 0;
  const queue = queueDouble({
    host,
    read: () => room.state,
    write: (state) => {
      writes++;
      room.state = state;
      sockets.forEach((socket) => socket.invalidateState({ roomId, state }));
    },
  });
  async function configure(target: Page, user: string) {
    await target.route("https://i.ytimg.com/**", (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#203947"/></svg>',
      }),
    );
    sockets.push(await mockRoomSocket(target));
    await target.route("https://www.youtube.com/**", (route) => {
      expect(new URL(route.request().url()).pathname).toBe("/iframe_api");
      scripts++;
      return route.fulfill({
        contentType: "application/javascript",
        body: apiDouble,
      });
    });
    await target.route("**/auth/v1/signup", (route) =>
      route.fulfill({
        json: {
          access_token: `mock-${user}`,
          token_type: "bearer",
          expires_in: 3600,
          refresh_token: `refresh-${user}`,
          user: {
            id: user,
            aud: "authenticated",
            role: "authenticated",
            app_metadata: {},
            user_metadata: {},
            created_at: now,
            is_anonymous: true,
          },
        },
      }),
    );
    await target.route("**/rest/v1/**", async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (await queue(route, user)) return;
      if (path.endsWith("/join_room") || path.endsWith("/rooms"))
        return route.fulfill({ json: room });
      if (path.endsWith("/room_members"))
        return route.fulfill({
          json: [host, guest].map((id) => ({
            user_id: id,
            room_id: roomId,
            nickname: id === host ? "เจ้าของ" : "เพื่อน",
            can_play: true,
            joined_at: now,
            last_seen_at: now,
            left_at: null,
          })),
        });
      if (path.endsWith("/server_time"))
        return route.fulfill({ json: new Date().toISOString() });
      if (
        path.endsWith("/set_room_source") ||
        path.endsWith("/update_playback")
      ) {
        if (user !== host) guestWrites++;
        writes++;
        const body = route.request().postDataJSON();
        if (body.p_expected_rev !== room.state.rev)
          return route.fulfill({ json: { applied: false, state: room.state } });
        room.state = {
          ...room.state,
          ...(body.p_source
            ? { source: body.p_source, position: 0, status: "paused" }
            : { position: body.p_position, status: body.p_status }),
          rev: room.state.rev + 1,
          anchorAt: Date.now(),
        };
        await route.fulfill({ json: { applied: true, state: room.state } });
        sockets.forEach((socket) =>
          socket.invalidateState({ roomId, state: room.state }),
        );
        return;
      }
      return route.fulfill({ status: 204 });
    });
    await mockAccountSession(
      target,
      user,
      user === host ? "host_user" : "guest_user",
    );
    await target.goto("/room/ABCDEFG2");
    await expect(
      target.getByRole("heading", { name: "ห้อง ABCDEFG2", exact: true }),
    ).toBeVisible();
    await expect(target.getByRole("dialog")).toHaveCount(0);
  }
  await configure(page, host);
  const panel = page.getByRole("region", { name: "หน้า YouTube", exact: true });
  await panel
    .getByLabel("วางลิงก์ YouTube", { exact: true })
    .fill("https://youtu.be/abcdefghijk?t=30");
  expect(scripts).toBe(0);
  await panel.getByRole("button", { name: "เข้าคิว", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(() => room.state.position).toBe(30);
  await expect
    .poll(async () =>
      Number(await page.locator("iframe").getAttribute("data-position")),
    )
    .toBeGreaterThanOrEqual(30);
  await expect(
    page.getByRole("button", { name: "หยุดทั้งห้อง", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "หยุดทั้งห้อง", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "ควบคุม YouTube ทั้งห้อง" }),
  ).toBeVisible();
  expect(scripts).toBe(1);
  await expect(page.locator("iframe")).toHaveCount(1);
  const frameBox = await page.locator("iframe").boundingBox();
  expect(frameBox?.width).toBeGreaterThanOrEqual(200);
  expect(frameBox?.height).toBeGreaterThanOrEqual(200);
  const controlsBox = await page
    .getByRole("region", { name: "แถบควบคุมทั้งห้อง", exact: true })
    .boundingBox();
  expect(controlsBox!.y).toBeGreaterThanOrEqual(frameBox!.y + frameBox!.height);
  await expect(
    page.getByRole("button", { name: "เล่นทั้งห้อง", exact: true }),
  ).toBeEnabled();
  await page.screenshot({
    path: test.info().outputPath("youtube-room.png"),
    fullPage: true,
  });
  const viewerContext = await browser.newContext();
  const viewer = await viewerContext.newPage();
  await configure(viewer, guest);
  await expect(viewer.locator("iframe")).toHaveCount(1);
  expect(scripts).toBe(2);
  await expect(
    viewer.getByRole("button", { name: "เล่นทั้งห้อง", exact: true }),
  ).toBeDisabled();
  const before = writes;
  await viewer
    .getByRole("button", { name: "ปิดเสียงเฉพาะเครื่อง", exact: true })
    .click();
  await expect(viewer.locator("iframe")).toHaveAttribute("data-muted", "true");
  const volume = viewer.getByRole("slider", {
    name: "ระดับเสียงเฉพาะเครื่อง",
    exact: true,
  });
  await viewer
    .getByRole("button", { name: "เปิดเสียงเฉพาะเครื่อง", exact: true })
    .click();
  if (viewer.viewportSize()!.width > 600) {
    await volume.focus();
    await volume.press("Home");
    await expect(viewer.locator("iframe")).toHaveAttribute("data-volume", "0");
  } else await expect(volume).toHaveCount(0); // Mobile uses mute/native YouTube volume.
  expect(writes).toBe(before);
  await page.getByRole("button", { name: "เต็มจอตัวเล่น", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => document.fullscreenElement !== null))
    .toBe(true);
  await expect(page.locator("iframe")).toHaveCount(1);
  await page.evaluate(() => document.exitFullscreen());
  await expect
    .poll(() => page.evaluate(() => document.fullscreenElement === null))
    .toBe(true);
  expect(writes).toBe(before);
  await expect(
    viewer.getByText("ห้องหยุดอยู่ · รอเจ้าของห้องกด", { exact: false }),
  ).toBeVisible();
  await viewer
    .frameLocator("iframe")
    .getByRole("button", { name: "Play test video" })
    .click();
  await expect(viewer.locator("iframe")).toHaveAttribute(
    "data-state",
    "paused",
  );
  expect(writes).toBe(before);
  await page.getByTestId("live-room-scroll").evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await page
    .frameLocator("iframe")
    .getByRole("button", { name: "Play test video" })
    .click();
  await expect.poll(() => writes).toBeGreaterThan(before);
  await expect.poll(() => room.state.status).toBe("playing");
  await expect(
    viewer.getByRole("button", { name: "หยุดทั้งห้อง", exact: true }),
  ).toBeDisabled();
  await expect(
    viewer.getByRole("button", { name: "แตะเพื่อหยุด", exact: true }),
  ).toHaveCount(0);
  await expect(viewer.locator("iframe")).toHaveAttribute(
    "data-state",
    "playing",
  );
  // Observe actual adapter playback, not just a label derived from canonical state.
  await expect
    .poll(async () =>
      Number(await viewer.locator("iframe").getAttribute("data-position")),
    )
    .toBeGreaterThan(31);
  await expect(page.locator("iframe")).toHaveAttribute("data-state", "playing");
  const beforeNativeToggle = writes;
  await viewer
    .frameLocator("iframe")
    .getByRole("button", { name: "Play test video" })
    .click();
  await expect(viewer.locator("iframe")).toHaveAttribute(
    "data-state",
    "playing",
  );
  expect(writes).toBe(beforeNativeToggle);
  // No overlay or redundant tap button obstructs the official provider controls.
  const tapButton = await page
    .getByRole("button", { name: "หยุดทั้งห้อง", exact: true })
    .boundingBox();
  const videoBounds = await page.locator("iframe").boundingBox();
  expect(
    tapButton!.x >= videoBounds!.x + videoBounds!.width ||
      tapButton!.y >= videoBounds!.y + videoBounds!.height,
  ).toBe(true);
  const beforeScroll = writes;
  // With the mini-player enabled the actual iframe remains visible. Disable it
  // to continue verifying the original offscreen playback safety behavior.
  await page.getByRole("button", { name: "ตัวเล่นลอย", exact: true }).click();
  await page.getByTestId("live-room-scroll").evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(page.locator("iframe")).toHaveAttribute("data-state", "paused");
  await expect(
    page.getByText("เลื่อนกลับมาที่ตัวเล่น YouTube เพื่อเล่นต่อ ระบบหยุดเมื่อมองไม่เห็นตัวเล่น", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "กลับไปที่ตัวเล่น YouTube", exact: true }),
  ).toBeVisible();
  expect(room.state.status).toBe("playing");
  expect(writes).toBe(beforeScroll);
  await page
    .getByRole("button", { name: "กลับไปที่ตัวเล่น YouTube", exact: true })
    .click();
  await expect(page.locator("iframe")).toHaveAttribute("data-state", "playing");
  expect(writes).toBe(beforeScroll);
  await page
    .frameLocator("iframe")
    .getByRole("button", { name: "Play test video" })
    .click();
  await expect.poll(() => room.state.status).toBe("paused");
  await expect(viewer.locator("iframe")).toHaveAttribute(
    "data-state",
    "paused",
  );
  // Respect the production 500ms command throttle before a new independent gesture.
  await page.waitForTimeout(550);
  const slider = page.getByRole("slider", { name: "กรอวิดีโอ", exact: true });
  await slider.focus();
  await slider.press("Home");
  await expect.poll(() => room.state.position).toBe(0);
  await expect
    // YouTube intentionally has a 5s seek cooldown; allow the next sync tick too.
    .poll(
      async () =>
        Number(await viewer.locator("iframe").getAttribute("data-position")),
      { timeout: 10_000 },
    )
    .toBeLessThan(0.2);
  expect(guestWrites).toBe(0);
  await viewer
    .getByRole("button", { name: "หยุดเชื่อมต่อ YouTube", exact: true })
    .click();
  await expect(viewer.locator("iframe")).toHaveCount(0);
  await expect(viewer.getByLabel("ข้อความแชท")).toBeVisible();
  await page
    .getByRole("button", { name: "โหมดแชทอย่างเดียว", exact: true })
    .click();
  await expect(page.locator("iframe")).toHaveCount(0);
  await viewerContext.close();
});
