import { expect, test, type Page } from "@playwright/test";
import { mockRoomSocket } from "./helpers/realtime";
import { mockAccountSession } from "./helpers/account";

// Own API double: all official-script requests intercepted; iframe contains only local HTML.
const apiDouble = `
window.YT = { Player: class {
  constructor(mount, options) {
    this.options = options; this.state = -1; this.position = 0; this.started = 0; this.timer = null;
    this.iframe = document.createElement('iframe');
    this.iframe.title = 'YouTube test player';
    this.iframe.srcdoc = '<html><body style="margin:0;background:#111;color:white"><button>Play test video</button></body></html>';
    this.iframe.addEventListener('load', () => {
      this.iframe.contentDocument.querySelector('button').onclick = () => {
        this.playVideo();
      };
      options.events.onReady({target:this});
    });
    mount.replaceWith(this.iframe);
  }
  cueVideoById(options) { this.id = options.videoId; this.state = 5; this.options.events.onStateChange({data:5,target:this}); }
  playVideo() {
    if(this.state === 1 || this.timer) return;
    this.state = 3; this.iframe.dataset.state = 'buffering'; this.options.events.onStateChange({data:3,target:this});
    this.timer = setTimeout(() => {
      this.timer = null; this.state = 1; this.iframe.dataset.state = 'playing';
      this.started = performance.now(); this.options.events.onStateChange({data:1,target:this});
    }, 180);
  }
  pauseVideo() { clearTimeout(this.timer); this.timer = null; if(this.state === 1) this.position = this.getCurrentTime(); this.state = 2; this.iframe.dataset.state = 'paused'; this.options.events.onStateChange({data:2,target:this}); }
  seekTo(position) { this.position = position; this.started = performance.now(); }
  getPlayerState() { return this.state; }
  getCurrentTime() { const current = this.position + (this.state === 1 ? (performance.now()-this.started)/1000 : 0); this.iframe.dataset.position = String(current); return current; }
  getDuration() { return 120; }
  getPlaybackRate() { return 1; }
  getIframe() { return this.iframe; }
  destroy() { clearTimeout(this.timer); this.timer = null; this.iframe.remove(); }
}};
window.onYouTubeIframeAPIReady();
`;

test("YouTube consent, playable preview, start time, host controls and viewer cleanup without remote media", async ({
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
    state: {
      source: null as null | { provider: string; ref: string },
      status: "paused",
      position: 0,
      anchorAt: Date.now(),
      rev: 0,
      by: host,
    },
  };
  const sockets: Awaited<ReturnType<typeof mockRoomSocket>>[] = [];
  let scripts = 0;
  let guestWrites = 0;
  let writes = 0;
  async function configure(target: Page, user: string) {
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
    await mockAccountSession(target, user);
    await target.goto("/room/ABCDEFG2");
    await target
      .getByLabel("ชื่อเล่นของคุณ")
      .fill(user === host ? "เจ้าของ" : "เพื่อน");
    await target
      .getByRole("dialog")
      .getByRole("button", { name: "เข้าห้อง", exact: true })
      .click();
    await expect(target.getByRole("dialog")).toHaveCount(0);
  }
  await configure(page, host);
  await page.getByRole("button", { name: "เพิ่มวิดีโอ", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("วางลิงก์วิดีโอ")
    .fill("https://youtu.be/abcdefghijk?t=30");
  await dialog.getByLabel("ฉันมีสิทธิ์ใช้งานและแชร์วิดีโอนี้กับสมาชิกในห้อง").check();
  await dialog.getByRole("button", { name: "ตรวจลิงก์", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("ยอมรับนโยบาย");
  expect(scripts).toBe(0);
  await dialog
    .getByLabel("ฉันยอมรับเงื่อนไขและอนุญาตการเชื่อมต่อ YouTube", { exact: false })
    .check();
  await dialog.getByRole("button", { name: "ตรวจลิงก์", exact: true }).click();
  const load = dialog.getByRole("button", { name: "โหลดเข้าห้อง", exact: true });
  await expect(load).toBeDisabled();
  await dialog
    .frameLocator("iframe")
    .getByRole("button", { name: "Play test video" })
    .click();
  await expect(load).toBeEnabled();
  await load.click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => room.state.position).toBe(30);
  await expect(
    page.getByRole("heading", { name: "ควบคุม YouTube ทั้งห้อง" }),
  ).toBeVisible();
  expect(scripts).toBe(1);
  await expect(page.locator("iframe")).toHaveCount(1);
  const frameBox = await page.locator("iframe").boundingBox();
  expect(frameBox?.width).toBeGreaterThanOrEqual(200);
  expect(frameBox?.height).toBeGreaterThanOrEqual(200);
  const controlsBox = await page
    .getByRole("heading", { name: "ควบคุม YouTube ทั้งห้อง" })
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
  await expect(
    viewer.getByRole("button", {
      name: "ยอมรับนโยบายและเชื่อมต่อ YouTube",
      exact: true,
    }),
  ).toBeVisible();
  await expect(viewer.locator("iframe")).toHaveCount(0);
  expect(scripts).toBe(1);
  await viewer
    .getByRole("button", { name: "ยอมรับนโยบายและเชื่อมต่อ YouTube", exact: true })
    .click();
  await expect(viewer.locator("iframe")).toHaveCount(1);
  await expect(
    viewer.getByRole("button", { name: "เล่นทั้งห้อง", exact: true }),
  ).toBeDisabled();
  const before = writes;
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
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.getByRole("button", { name: "เล่นทั้งห้อง", exact: true }).click();
  await expect.poll(() => writes).toBeGreaterThan(before);
  await expect.poll(() => room.state.status).toBe("playing");
  await expect(
    viewer.getByRole("button", { name: "หยุดทั้งห้อง", exact: true }),
  ).toBeDisabled();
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
  const beforeScroll = writes;
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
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
  await page.getByRole("button", { name: "หยุดทั้งห้อง", exact: true }).click();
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
    .poll(async () =>
      Number(await viewer.locator("iframe").getAttribute("data-position")),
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
