import { expect, test, type Page } from "@playwright/test";
import { mockRoomSocket } from "./helpers/realtime";
import { mockAccountSession } from "./helpers/account";
import { apiDouble } from "./helpers/youtube";

async function fixture(page: Page, guest = false, configured = true) {
  const host = "00000000-0000-4000-8000-000000000001";
  const viewer = "00000000-0000-4000-8000-000000000002";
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
    state: {
      source: { provider: "youtube", ref: "abcdefghijk" },
      status: "paused",
      position: 0,
      anchorAt: Date.now(),
      rev: 0,
      by: host,
    },
  };
  const counts = {
    joins: 0,
    writes: 0,
    searches: 0,
    popular: 0,
    images: 0,
    scripts: 0,
  };
  const socket = await mockRoomSocket(page);
  await page.route("https://www.youtube.com/**", (route) => {
    expect(new URL(route.request().url()).pathname).toBe("/iframe_api");
    counts.scripts++;
    return route.fulfill({
      contentType: "application/javascript",
      body: apiDouble,
    });
  });
  await page.route("https://i.ytimg.com/**", (route) => {
    counts.images++;
    return route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#203947"/></svg>',
    });
  });
  await page.route("**/api/youtube/config", (route) =>
    route.fulfill({ json: { configured } }),
  );
  await page.route("**/api/youtube/search?**", (route) => {
    expect(route.request().headers()["authorization"]).toMatch(/^Bearer /);
    expect(new URL(route.request().url()).searchParams.get("roomId")).toBe(
      roomId,
    );
    if (new URL(route.request().url()).searchParams.get("mode") === "popular") {
      counts.popular++;
      return route.fulfill({
        json: {
          items: [
            {
              videoId: "lmnopqrstuv",
              title: "เพลงสำหรับค่ำคืนของเรา — Official Music Video",
              channel: "ช่องดนตรีตัวอย่าง",
              duration: "PT3M43S",
              views: "2400000",
            },
            {
              videoId: "123456789ab",
              title: "มองดาวไปด้วยกัน | Live Session",
              channel: "Acoustic Room",
              duration: "PT4M46S",
              views: "958000",
            },
            {
              videoId: "23456789abc",
              title: "จังหวะที่พอดี (Official MV)",
              channel: "Music Studio",
              duration: "PT3M50S",
              views: "2100000",
            },
            {
              videoId: "3456789abcd",
              title: "ระหว่างทาง — Acoustic Version",
              channel: "Evening Sessions",
              duration: "PT3M16S",
              views: "3300000",
            },
          ],
        },
      });
    }
    counts.searches++;
    return route.fulfill({
      json: {
        items: [
          {
            videoId: "lmnopqrstuv",
            title: "<script>unsafeTitle()</script>",
            channel: "ช่องตัวอย่าง",
          },
        ],
      },
    });
  });
  await page.route("**/rest/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/join_room")) {
      counts.joins++;
      return route.fulfill({ json: room });
    }
    if (path.endsWith("/rooms")) return route.fulfill({ json: room });
    if (path.endsWith("/room_members"))
      return route.fulfill({
        json: [host, viewer].map((id) => ({
          user_id: id,
          room_id: roomId,
          nickname: id === host ? "source_host" : "source_guest",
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
      counts.writes++;
      expect(guest).toBe(false);
      const body = route.request().postDataJSON();
      room.state = {
        ...room.state,
        ...(body.p_source
          ? { source: body.p_source, position: 0, status: "paused" }
          : { position: body.p_position, status: body.p_status }),
        rev: room.state.rev + 1,
        anchorAt: Date.now(),
      };
      await route.fulfill({ json: { applied: true, state: room.state } });
      socket.invalidateState({ roomId, state: room.state });
      return;
    }
    return route.fulfill({ status: 204 });
  });
  await mockAccountSession(
    page,
    guest ? viewer : host,
    guest ? "source_guest" : "source_host",
  );
  await page.goto("/room/ABCDEFG2");
  await expect(
    page.getByRole("heading", { name: "ห้อง ABCDEFG2", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "เชื่อมต่อแล้ว" }),
  ).toBeVisible();
  return { counts, room };
}

test("provider routes preserve the player/chat/membership; charts load automatically and admission still needs playable preview", async ({
  page,
}) => {
  const { counts, room } = await fixture(page);
  await expect(
    page.getByRole("heading", {
      name: "เพลงสำหรับค่ำคืนของเรา — Official Music Video",
      exact: true,
    }),
  ).toBeVisible();
  expect(counts.popular).toBe(1);
  const nav = page.getByRole("navigation", {
    name: "เลือกแหล่งวิดีโอ",
    exact: true,
  });
  await expect(nav.locator('a[href$="/youtube"]')).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page
    .getByRole("button", { name: "ยอมรับนโยบายและเชื่อมต่อ YouTube", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "เล่นทั้งห้อง", exact: true }),
  ).toBeEnabled();
  const frame = await page.locator("iframe").elementHandle();
  expect(frame).not.toBeNull();
  await page
    .getByLabel("ข้อความแชท", { exact: true })
    .fill("draft survives navigation");
  for (const section of ["links", "netflix", "uploads", "youtube"]) {
    await nav.locator(`a[href$="/${section}"]`).click();
    await expect(page).toHaveURL(new RegExp(`/room/ABCDEFG2/${section}$`));
    await expect(nav.locator(`a[href$="/${section}"]`)).toHaveAttribute(
      "aria-current",
      "page",
    );
    expect(await frame!.evaluate((element) => element.isConnected)).toBe(true);
    await expect(page.locator("iframe")).toHaveCount(1);
  }
  await expect(page.getByLabel("ข้อความแชท", { exact: true })).toHaveValue(
    "draft survives navigation",
  );
  expect(counts.joins).toBe(1);
  expect(counts.writes).toBe(0);
  expect(counts.scripts).toBe(1);
  const panel = page.getByRole("region", { name: "หน้า YouTube", exact: true });
  await expect(
    panel.getByLabel("ค้นหาใน YouTube", { exact: true }),
  ).toBeEnabled();
  await expect(panel.getByRole("checkbox")).toHaveCount(0);
  expect(counts.searches).toBe(0);
  await expect(
    panel.getByRole("heading", {
      name: "เพลงสำหรับค่ำคืนของเรา — Official Music Video",
      exact: true,
    }),
  ).toBeVisible();
  // Initial room entry and return to the YouTube route each load once.
  expect(counts.popular).toBe(2);
  expect(counts.writes).toBe(0);
  await expect(panel.getByText("3:43", { exact: true })).toBeVisible();
  await page.screenshot({
    path: test.info().outputPath("youtube-dashboard.png"),
    fullPage: true,
  });
  const playerBox = await page
    .getByRole("region", { name: "เครื่องเล่นวิดีโอ", exact: true })
    .boundingBox();
  const browserBox = await page
    .getByRole("complementary", { name: "แหล่งวิดีโอในห้อง", exact: true })
    .boundingBox();
  if (page.viewportSize()!.width > 800)
    expect(browserBox!.x).toBeGreaterThanOrEqual(
      playerBox!.x + playerBox!.width,
    );
  else
    expect(browserBox!.y).toBeGreaterThanOrEqual(
      playerBox!.y + playerBox!.height,
    );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await panel.getByLabel("ค้นหาใน YouTube", { exact: true }).fill("friends");
  await expect(
    panel.getByRole("button", { name: "ค้นหา", exact: true }),
  ).toBeEnabled();
  expect(counts.popular).toBe(2);
  await panel.getByRole("button", { name: "ค้นหา", exact: true }).click();
  await expect(
    panel.getByRole("heading", {
      name: "<script>unsafeTitle()</script>",
      exact: true,
    }),
  ).toBeVisible();
  expect(await panel.locator("script").count()).toBe(0);
  expect(counts.searches).toBe(1);
  await panel.getByRole("button", { name: "เลือกวิดีโอ", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("วางลิงก์วิดีโอ")).toHaveValue(
    "https://www.youtube.com/watch?v=lmnopqrstuv",
  );
  await expect(dialog.getByRole("tablist")).toHaveCount(0);
  const load = dialog.getByRole("button", { name: "โหลดเข้าห้อง", exact: true });
  await expect(load).toBeDisabled();
  expect(counts.writes).toBe(0);
  await dialog
    .getByRole("checkbox", {
      name: "ฉันมีสิทธิ์ใช้งานและแชร์วิดีโอนี้กับสมาชิกในห้อง",
      exact: true,
    })
    .check();
  await dialog
    .getByRole("checkbox", {
      name: "ฉันยอมรับเงื่อนไขและอนุญาตการเชื่อมต่อ YouTube",
      exact: false,
    })
    .check();
  await dialog.getByRole("button", { name: "ตรวจลิงก์", exact: true }).click();
  await expect(load).toBeDisabled();
  await dialog
    .frameLocator("iframe")
    .getByRole("button", { name: "Play test video" })
    .click();
  await expect(load).toBeEnabled();
  await load.click();
  await expect(dialog).toHaveCount(0);
  expect(counts.writes).toBe(1);
  expect(room.state.source.ref).toBe("lmnopqrstuv");
  await page.screenshot({
    path: test.info().outputPath("source-page-youtube.png"),
    fullPage: true,
  });
});

test("guest source pages remain read-only and never automatically spend chart quota", async ({
  page,
}) => {
  const { counts } = await fixture(page, true, true);
  const panel = page.getByRole("region", { name: "หน้า YouTube", exact: true });
  await expect(
    panel.getByLabel("วางลิงก์ YouTube", { exact: true }),
  ).toBeDisabled();
  await expect(
    panel.getByRole("button", { name: "ค้นหา", exact: true }),
  ).toBeDisabled();
  await expect(
    panel.getByText("เกี่ยวกับข้อมูลและนโยบาย YouTube", { exact: true }),
  ).toBeVisible();
  const nav = page.getByRole("navigation", {
    name: "เลือกแหล่งวิดีโอ",
    exact: true,
  });
  await nav.locator('a[href$="/links"]').click();
  await expect(
    page.getByLabel("วางลิงก์ไฟล์วิดีโอ", { exact: true }),
  ).toBeDisabled();
  expect(counts.writes).toBe(0);
  expect(counts.searches).toBe(0);
  expect(counts.popular).toBe(0);
  expect(counts.joins).toBe(1);
});

test("host can prepare a pasted link without a Data API key and without contacting YouTube", async ({
  page,
}) => {
  const { counts } = await fixture(page, false, false);
  const panel = page.getByRole("region", { name: "หน้า YouTube", exact: true });
  await panel
    .getByLabel("วางลิงก์ YouTube", { exact: true })
    .fill("https://youtu.be/abcdefghijk");
  await panel.getByRole("button", { name: "เตรียมวิดีโอ", exact: true }).click();
  await expect(page.getByRole("dialog").getByLabel("วางลิงก์วิดีโอ")).toHaveValue(
    "https://youtu.be/abcdefghijk",
  );
  expect(counts.scripts).toBe(0);
  expect(counts.searches).toBe(0);
  expect(counts.popular).toBe(0);
  expect(counts.writes).toBe(0);
});
