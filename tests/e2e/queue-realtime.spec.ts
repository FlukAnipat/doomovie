import { expect, test, type Page } from "@playwright/test";
import { mockAccountSession } from "./helpers/account";
import { mockRoomSocket } from "./helpers/realtime";
import { queueDouble } from "./helpers/queue";
import { apiDouble } from "./helpers/youtube";
import { playbackStateSchema } from "@/lib/player/state";

test("member attribution, private realtime updates, owner cross removal and automatic muted playback stay synchronized", async ({
  page,
  browser,
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const host = "00000000-0000-4000-8000-000000000001";
  const guest = "00000000-0000-4000-8000-000000000002";
  const roomId = "00000000-0000-4000-8000-000000000003";
  const now = new Date().toISOString();
  const room = {
    title: "ห้องฟังเพลงของเรา",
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
  let playbackWrites = 0;
  let deleted = false;
  const queue = queueDouble({
    host,
    read: () => room.state,
    name: (id) => (id === host ? "room_owner" : "music_friend"),
    write: (state) => {
      room.state = state;
      playbackWrites++;
      sockets.forEach((socket) => socket.invalidateState({ roomId, state }));
    },
    publish: (queueRev) =>
      sockets.forEach((socket) => socket.invalidateQueue({ roomId, queueRev })),
  });
  async function configure(target: Page, user: string) {
    await target.setViewportSize({ width: 1600, height: 1000 });
    await target.addInitScript(() => {
      (
        window as unknown as { __blockAutoplayOnce: boolean }
      ).__blockAutoplayOnce = true;
    });
    sockets.push(await mockRoomSocket(target));
    await target.route("https://www.youtube.com/**", (route) =>
      route.fulfill({ contentType: "application/javascript", body: apiDouble }),
    );
    await target.route("https://i.ytimg.com/**", (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#203947"/></svg>',
      }),
    );
    await target.route("**/api/youtube/config", (route) =>
      route.fulfill({ json: { configured: false } }),
    );
    await target.route("**/rest/v1/**", async (route) => {
      if (await queue(route, user)) return;
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith("/rooms") || path.endsWith("/join_room"))
        return route.fulfill(
          deleted
            ? { status: 406, json: { code: "PGRST116" } }
            : { json: room },
        );
      if (path.endsWith("/room_members"))
        return route.fulfill({
          json: [host, guest].map((id) => ({
            user_id: id,
            room_id: roomId,
            nickname: id === host ? "room_owner" : "music_friend",
            can_play: true,
            joined_at: now,
            last_seen_at: now,
            left_at: null,
          })),
        });
      if (path.endsWith("/server_time"))
        return route.fulfill({ json: new Date().toISOString() });
      return route.fulfill({ status: 204 });
    });
    await mockAccountSession(
      target,
      user,
      user === host ? "room_owner" : "music_friend",
    );
    await target.goto("/room/ABCDEFG2");
    await expect(
      target.getByRole("status").filter({ hasText: "เชื่อมต่อแล้ว" }),
    ).toBeVisible();
  }
  const context = await browser.newContext();
  try {
    const friend = await context.newPage();
    await configure(page, host);
    await configure(friend, guest);
    const panel = (target: Page) =>
      target.getByRole("region", { name: "คิววิดีโอของห้อง", exact: true });
    async function add(target: Page, id: string) {
      const source = target.getByRole("region", {
        name: "หน้า YouTube",
        exact: true,
      });
      await source
        .getByLabel("วางลิงก์ YouTube", { exact: true })
        .fill(`https://youtu.be/${id}`);
      await source.getByRole("button", { name: "เข้าคิว", exact: true }).click();
      await expect(
        source.getByLabel("วางลิงก์ YouTube", { exact: true }),
      ).toHaveValue("");
    }
    await add(friend, "abcdefghijk");
    for (const target of [page, friend]) {
      await expect(target.locator("iframe")).toHaveAttribute(
        "data-state",
        "playing",
        { timeout: 2000 },
      );
      await expect(target.locator("iframe")).toHaveAttribute(
        "data-muted",
        "true",
      );
      await expect(
        panel(target).getByText(/เพิ่มโดย music_friend/),
      ).toBeVisible();
    }
    expect(playbackWrites).toBe(1); // Muted browser fallback never writes canonical playback.
    await expect(
      page.locator("header").getByRole("link", { name: "หน้าแรก", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "doomovie กลับหน้าแรก", exact: true }),
    ).toHaveAttribute("href", "/lobby");
    const enableAudio = page.getByRole("button", {
      name: "แตะเพื่อเล่นเสียง",
      exact: true,
    });
    const audioBounds = await enableAudio.boundingBox();
    const iframeBounds = await page.locator("iframe").boundingBox();
    expect(
      audioBounds!.x >= iframeBounds!.x + iframeBounds!.width ||
        audioBounds!.y >= iframeBounds!.y + iframeBounds!.height,
    ).toBe(true); // Custom UI must not overlay provider controls/branding.
    await enableAudio.click();
    await expect(enableAudio).toHaveCount(0);
    await expect(page.locator("iframe")).toHaveAttribute("data-muted", "false");
    await expect(page.locator("iframe")).toHaveAttribute(
      "data-state",
      "playing",
    );
    await expect(friend.locator("iframe")).toHaveAttribute(
      "data-muted",
      "true",
    );
    expect(playbackWrites).toBe(1);
    await page
      .getByLabel("ข้อความแชท", { exact: true })
      .fill("draft survives reconnect");
    const stableFrame = await page.locator("iframe").elementHandle();
    for (let attempt = 0; attempt < 2; attempt++) {
      sockets[0]!.failStateChannel();
      await expect(
        page.getByRole("status").filter({ hasText: "กำลังเชื่อมต่อใหม่" }),
      ).toBeVisible();
      await expect(page.locator("iframe")).toHaveCount(1);
      await expect(panel(page).locator("time")).toHaveText("2:00");
      await expect(
        page.getByRole("button", { name: "หยุดทั้งห้อง", exact: true }),
      ).toBeDisabled();
      await expect(
        page.getByRole("status").filter({ hasText: "เชื่อมต่อแล้ว" }),
      ).toBeVisible();
      await expect(page.locator("iframe")).toHaveAttribute(
        "data-state",
        "playing",
      );
      expect(
        await stableFrame!.evaluate(
          (element) => element === document.querySelector("iframe"),
        ),
      ).toBe(true);
      expect(
        await page.evaluate(
          () =>
            (window as unknown as { __youtubePlayers: unknown[] })
              .__youtubePlayers.length,
        ),
      ).toBe(1);
      await expect(page.getByLabel("ข้อความแชท", { exact: true })).toHaveValue(
        "draft survives reconnect",
      );
    }
    expect(sockets[0]!.joined).toHaveLength(6);
    expect(playbackWrites).toBe(1);
    await page
      .getByLabel("ข้อความแชท", { exact: true })
      .fill("player stays visible beside chat");
    const visibleGeometry = await page.evaluate(() => {
      const video = document.querySelector("iframe")!.getBoundingClientRect();
      const chat = document
        .querySelector('[aria-label="ข้อความในห้อง"]')!
        .getBoundingClientRect();
      const dock = document
        .querySelector('[aria-label="แถบควบคุมทั้งห้อง"]')!
        .getBoundingClientRect();
      return {
        videoTop: video.top,
        videoBottom: video.bottom,
        chatBottom: chat.bottom,
        dockTop: dock.top,
        fits: document.documentElement.scrollWidth <= innerWidth,
      };
    });
    expect(visibleGeometry.videoTop).toBeGreaterThanOrEqual(0);
    expect(visibleGeometry.videoBottom).toBeLessThan(visibleGeometry.dockTop);
    expect(visibleGeometry.chatBottom).toBeLessThan(visibleGeometry.dockTop);
    expect(visibleGeometry.fits).toBe(true);
    await add(friend, "lmnopqrstuv");
    await expect(panel(page).locator("li")).toHaveCount(1, { timeout: 2000 }); // Faster than 15s fallback polling.
    await add(page, "123456789ab");
    await expect(panel(friend).locator("li")).toHaveCount(2, { timeout: 2000 });
    await expect(
      panel(friend).getByRole("button", {
        name: "ลบ 123456789ab ออกจากคิว",
        exact: true,
      }),
    ).toBeDisabled();
    await expect(
      panel(friend).getByRole("button", {
        name: "นำเพลงปัจจุบันออก",
        exact: true,
      }),
    ).toBeDisabled();
    await panel(friend)
      .getByRole("button", { name: "ลบ lmnopqrstuv ออกจากคิว", exact: true })
      .click();
    await expect(panel(page).locator("li")).toHaveCount(1, { timeout: 2000 });
    await panel(page)
      .getByRole("button", { name: "ลบ 123456789ab ออกจากคิว", exact: true })
      .click();
    await expect(panel(friend).locator("li")).toHaveCount(0, { timeout: 2000 });
    await panel(page)
      .getByRole("button", { name: "นำเพลงปัจจุบันออก", exact: true })
      .click();
    await expect(page.locator("iframe")).toHaveCount(0);
    await expect(friend.locator("iframe")).toHaveCount(0, { timeout: 2000 });
    expect(room.state.source).toBeNull();
    await add(friend, "23456789abc");
    await expect(page.locator("iframe")).toHaveAttribute(
      "data-state",
      "playing",
    );
    await expect(friend.locator("iframe")).toHaveAttribute(
      "data-state",
      "playing",
    );
    await add(friend, "3456789abcd");
    await add(page, "456789abcde");
    await expect(panel(page).locator("li")).toHaveCount(2, { timeout: 2000 });
    await page.setViewportSize({ width: 1600, height: 900 });
    const waitingCross = await panel(page)
      .getByRole("button", { name: "ลบ 3456789abcd ออกจากคิว", exact: true })
      .boundingBox();
    const queueBounds = await panel(page).boundingBox();
    expect(waitingCross!.y).toBeGreaterThanOrEqual(queueBounds!.y);
    expect(waitingCross!.y + waitingCross!.height).toBeLessThanOrEqual(
      queueBounds!.y + queueBounds!.height,
    );
    await page.setViewportSize({ width: 1600, height: 1000 });
    for (const socket of sockets) socket.assertPrivate();
    await page.screenshot({
      path: test.info().outputPath("balanced-realtime-room.png"),
      fullPage: false,
    });
    await page.getByRole("button", { name: "เต็มจอตัวเล่น", exact: true }).click();
    await expect
      .poll(() =>
        page.evaluate(() => {
          const frame = document.querySelector("iframe")!;
          return (
            document.fullscreenElement !== null &&
            frame.getBoundingClientRect().height >= innerHeight - 2
          );
        }),
      )
      .toBe(true);
    await page.evaluate(() => document.exitFullscreen());
    for (const viewport of [
      { width: 320, height: 568 },
      { width: 390, height: 844 },
      { width: 667, height: 375 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
      { width: 1366, height: 768 },
      { width: 1440, height: 900 },
      { width: 1920, height: 1080 },
    ]) {
      await page.setViewportSize(viewport);
      await page.getByTestId("live-room-scroll").evaluate((element) => {
        element.scrollTop = 0;
      });
      const layout = await page.evaluate(() => {
        const scroll = document.querySelector(
          '[data-testid="live-room-scroll"]',
        )! as HTMLElement;
        const dock = document.querySelector('[aria-label="แถบควบคุมทั้งห้อง"]')!;
        const dockRect = dock.getBoundingClientRect();
        const header = document
          .querySelector("header")!
          .getBoundingClientRect();
        const controls = [
          ...document.querySelector("header")!.querySelectorAll("a, button"),
        ].map((element) => {
          const rect = element.getBoundingClientRect();
          return {
            left: rect.left,
            right: rect.right,
            top: rect.top,
            bottom: rect.bottom,
            width: rect.width,
            height: rect.height,
          };
        });
        const cards = [
          '[aria-label="คิววิดีโอของห้อง"]',
          '[aria-label="หน้า YouTube"]',
          '[aria-label="ข้อความในห้อง"]',
          "aside",
        ].map((selector) => {
          const rect = document
            .querySelector(selector)!
            .getBoundingClientRect();
          return { left: rect.left, right: rect.right, width: rect.width };
        });
        return {
          width: scroll.getBoundingClientRect().width,
          fits:
            document.documentElement.scrollWidth <= innerWidth &&
            scroll.scrollWidth <= scroll.clientWidth,
          reserved: scroll.getBoundingClientRect().bottom <= dockRect.top,
          cards,
          buttons: [...dock.querySelectorAll("button")].map((button) => {
            const rect = button.getBoundingClientRect();
            return {
              left: rect.left,
              right: rect.right,
              bottom: rect.bottom,
              width: rect.width,
              height: rect.height,
            };
          }),
          inputSize: getComputedStyle(
            document.querySelector("input[placeholder]")!,
          ).fontSize,
          header: { height: header.height, bottom: header.bottom },
          controls,
          workspaceTop: document
            .querySelector('[aria-label="เครื่องเล่นวิดีโอ"]')!
            .getBoundingClientRect().top,
        };
      });
      expect(layout.fits, JSON.stringify(viewport)).toBe(true);
      expect(layout.reserved).toBe(true);
      expect(layout.width).toBeGreaterThan(viewport.width * 0.9);
      expect(layout.header.height).toBeLessThanOrEqual(
        viewport.width > 900 ? 64 : 96,
      );
      expect(layout.workspaceTop - layout.header.bottom).toBeLessThanOrEqual(
        10,
      );
      for (const control of layout.controls) {
        expect(control.left).toBeGreaterThanOrEqual(0);
        expect(control.right).toBeLessThanOrEqual(viewport.width);
        expect(control.top).toBeGreaterThanOrEqual(0);
        expect(control.bottom).toBeLessThanOrEqual(layout.header.bottom);
      }
      for (const card of layout.cards) {
        expect(card.left).toBeGreaterThanOrEqual(0);
        expect(card.right).toBeLessThanOrEqual(viewport.width);
        expect(card.width).toBeGreaterThan(200);
      }
      for (const button of layout.buttons) {
        expect(button.left).toBeGreaterThanOrEqual(0);
        expect(button.right).toBeLessThanOrEqual(viewport.width);
        expect(button.bottom).toBeLessThanOrEqual(viewport.height);
        if (viewport.width <= 600) {
          expect(button.width).toBeGreaterThanOrEqual(44);
          expect(button.height).toBeGreaterThanOrEqual(44);
        }
      }
      if (viewport.width <= 600) expect(layout.inputSize).toBe("16px");
      await page.screenshot({
        path: test.info().outputPath(`responsive-${viewport.width}.png`),
        fullPage: false,
      });
    }
    // Host end events advance FIFO, then clear playback for every peer immediately.
    for (const expected of ["3456789abcd", "456789abcde", null]) {
      await page.evaluate(() => {
        const players = (
          window as unknown as { __youtubePlayers: { finish: () => void }[] }
        ).__youtubePlayers;
        players.at(-1)!.finish();
      });
      await expect.poll(() => room.state.source?.ref ?? null).toBe(expected);
      if (expected) {
        for (const target of [page, friend]) {
          const player = target.locator("iframe");
          await expect(player).toHaveAttribute("data-video-id", expected);
          // A new ID can still be buffering. Only finish a song which
          // actually started on both peers, not the prior widget's ENDED.
          await expect(player).toHaveAttribute("data-state", "playing");
        }
      }
    }
    for (const target of [page, friend]) {
      await expect(target.locator("iframe")).toHaveCount(0, { timeout: 2000 });
      await expect(
        panel(target).getByRole("button", { name: "นำเพลงปัจจุบันออก" }),
      ).toHaveCount(0);
      await expect(panel(target).locator("li")).toHaveCount(0);
    }
    expect(room.state.position).toBe(0);
    expect(room.state.status).toBe("paused");
    await page.route("**/rest/v1/rpc/my_room_creation_count", (route) =>
      route.fulfill({ json: 3 }),
    );
    await page
      .getByRole("link", { name: "doomovie กลับหน้าแรก", exact: true })
      .click();
    await expect(page).toHaveURL(/\/lobby$/);
    await expect(
      page.getByRole("status", { name: "สถิติการสร้างห้อง" }),
    ).toContainText("3 ห้อง");
    await page.route("**/rest/v1/rpc/my_owned_rooms", (route) =>
      route.fulfill({
        json: {
          items: deleted
            ? []
            : [
                {
                  id: roomId,
                  code: room.code,
                  title: room.title,
                  hostOnlyControl: true,
                  createdAt: now,
                  revision: 0,
                },
              ],
          total: deleted ? 0 : 1,
          page: 1,
        },
      }),
    );
    await page
      .getByRole("region", { name: "ห้องของฉัน", exact: true })
      .getByRole("button", { name: "โหลดใหม่", exact: true })
      .click();
    await page
      .getByRole("region", { name: "ห้องของฉัน", exact: true })
      .getByRole("link", { name: "เข้าห้อง", exact: true })
      .click();
    await expect(page).toHaveURL(/\/room\/ABCDEFG2$/);
    await expect(
      page.getByRole("heading", { name: room.title, exact: true }),
    ).toBeVisible();
    await add(page, "56789abcdef");
    await expect(friend.locator("iframe")).toHaveAttribute(
      "data-state",
      "playing",
    );
    await page.route("**/rest/v1/rpc/delete_owned_room", (route) => {
      deleted = true;
      sockets.forEach((socket) => socket.invalidateRoom({ roomId }));
      return route.fulfill({ json: true });
    });
    await page
      .getByRole("link", { name: "doomovie กลับหน้าแรก", exact: true })
      .click();
    const owned = page.getByRole("region", { name: "ห้องของฉัน", exact: true });
    await owned
      .getByRole("button", { name: `ลบห้อง ${room.title}`, exact: true })
      .click();
    await page.getByRole("button", { name: "ยืนยันลบห้อง", exact: true }).click();
    await expect(owned).toContainText("ยังไม่มีห้องของคุณ");
    await expect(friend.locator("iframe")).toHaveCount(0);
    await expect(
      friend.getByRole("status").filter({ hasText: "ห้องไม่พร้อมใช้งาน" }),
    ).toBeVisible();
  } finally {
    await context.close();
  }
});
