import { expect, test, type Page } from "@playwright/test";
import { mockRoomSocket } from "./helpers/realtime";
import { mockAccountSession } from "./helpers/account";

/** Creates original, silent test footage locally; no third-party media/download. */
async function recordWebm(page: Page): Promise<Buffer> {
  await page.goto("/");
  const bytes = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 160;
    canvas.height = 90;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable");
    const stream = canvas.captureStream(10);
    const recorder = new MediaRecorder(stream, {
      mimeType: "video/webm;codecs=vp8",
    });
    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (event) => chunks.push(event.data);
    const finished = new Promise<void>((resolve, reject) => {
      recorder.onstop = () => resolve();
      recorder.onerror = () => reject(new Error("Test recording failed"));
    });
    let frame = 0;
    const draw = () => {
      context.fillStyle = frame++ % 2 ? "#122431" : "#233b4a";
      context.fillRect(0, 0, 160, 90);
      context.fillStyle = "#f2b84b";
      context.fillRect((frame * 5) % 140, 30, 20, 30);
    };
    draw();
    recorder.start();
    const timer = setInterval(draw, 100);
    await new Promise<void>((resolve) => setTimeout(resolve, 3000));
    recorder.stop();
    await finished;
    clearInterval(timer);
    stream.getTracks().forEach((track) => track.stop());
    return Array.from(
      new Uint8Array(
        await new Blob(chunks, { type: "video/webm" }).arrayBuffer(),
      ),
    );
  });
  const recorded = Buffer.from(bytes);
  await test
    .info()
    .attach("recorded-webm", { body: recorded, contentType: "video/webm" });
  return recorded;
}

test("host selects authorized HTML5 media; viewer follows commands without feedback writes", async ({
  page,
  browser,
}) => {
  const media = await recordWebm(page);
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
      source: null as null | { provider: string; ref: string; title?: string },
      status: "paused",
      position: 0,
      anchorAt: Date.now(),
      rev: 0,
      by: host,
    },
  };
  const sockets: Awaited<ReturnType<typeof mockRoomSocket>>[] = [];
  let playbackWrites = 0;
  let guestWrites = 0;
  let sourceWrites = 0;
  let releaseProbe: (() => Promise<void>) | undefined;
  async function configure(target: Page, user: string) {
    if (user === guest)
      await target.addInitScript(() => {
        const original = HTMLMediaElement.prototype.play;
        let denied = false;
        HTMLMediaElement.prototype.play = function () {
          if (!denied) {
            denied = true;
            return Promise.reject(
              new DOMException("Simulated autoplay policy", "NotAllowedError"),
            );
          }
          return original.call(this);
        };
      });
    sockets.push(await mockRoomSocket(target));
    await target.route("https://media.example.test/**", (route) => {
      if (new URL(route.request().url()).pathname === "/delayed") {
        return new Promise<void>((resolve) => {
          releaseProbe = async () => {
            try {
              await route.fulfill({ body: media, contentType: "video/webm" });
            } catch {
              /* Browser cancels the old media request on edit. */
            } finally {
              resolve();
            }
          };
        });
      }
      if (new URL(route.request().url()).pathname === "/unavailable.mp4")
        return route.fulfill({ status: 404, body: "Unavailable" });
      if (new URL(route.request().url()).pathname === "/watch")
        return route.fulfill({
          contentType: "text/html",
          body: "<html><body>Not a media file</body></html>",
        });
      const range = route
        .request()
        .headers()
        ["range"]?.match(/^bytes=(\d+)-(\d*)$/);
      if (!range)
        return route.fulfill({
          body: media,
          contentType: "video/webm",
          headers: { "Accept-Ranges": "bytes" },
        });
      const start = Number(range[1]);
      const end = range[2]
        ? Math.min(Number(range[2]), media.length - 1)
        : media.length - 1;
      return route.fulfill({
        status: 206,
        body: media.subarray(start, end + 1),
        contentType: "video/webm",
        headers: {
          "Accept-Ranges": "bytes",
          "Content-Range": `bytes ${start}-${end}/${media.length}`,
        },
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
      if (path.endsWith("/my_source_access"))
        return route.fulfill({
          json: {
            youtube: true,
            movies: true,
            netflix: true,
            links: true,
            uploads: true,
            screen: true,
          },
        });
      if (path.endsWith("/join_room") || path.endsWith("/rooms"))
        await route.fulfill({ json: room });
      else if (path.endsWith("/room_members"))
        await route.fulfill({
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
      else if (path.endsWith("/server_time"))
        await route.fulfill({ json: new Date().toISOString() });
      else if (
        path.endsWith("/set_room_source") ||
        path.endsWith("/update_playback")
      ) {
        if (user !== host) guestWrites++;
        const body: unknown = route.request().postDataJSON();
        if (!body || typeof body !== "object" || !("p_expected_rev" in body))
          throw new Error("Invalid playback command");
        if (body.p_expected_rev !== room.state.rev) {
          await route.fulfill({ json: { applied: false, state: room.state } });
          return;
        }
        if ("p_source" in body) {
          sourceWrites++;
          const source = body.p_source;
          if (
            !source ||
            typeof source !== "object" ||
            !("ref" in source) ||
            typeof source.ref !== "string"
          )
            throw new Error("Invalid source");
          room.state = {
            ...room.state,
            source: { provider: "html5", ref: source.ref },
            status: "paused",
            position: 0,
            rev: room.state.rev + 1,
            anchorAt: Date.now(),
          };
        } else {
          playbackWrites++;
          if (
            !("p_status" in body) ||
            typeof body.p_status !== "string" ||
            !("p_position" in body) ||
            typeof body.p_position !== "number"
          )
            throw new Error("Invalid command");
          room.state = {
            ...room.state,
            status: body.p_status,
            position: body.p_position,
            rev: room.state.rev + 1,
            anchorAt: Date.now(),
          };
        }
        await route.fulfill({ json: { applied: true, state: room.state } });
        sockets.forEach((socket) =>
          socket.invalidateState({ roomId, state: room.state }),
        );
      } else await route.fulfill({ status: 204 });
    });
    await mockAccountSession(
      target,
      user,
      user === host ? "host_user" : "guest_user",
    );
  }
  async function join(target: Page, nickname: string) {
    await target.goto("/room/ABCDEFG2");
    await expect(
      target.getByText(`คุณคือ ${nickname}`, { exact: false }),
    ).toBeVisible();
    await expect(
      target.getByRole("status").filter({ hasText: "เชื่อมต่อแล้ว" }),
    ).toBeVisible();
  }
  await configure(page, host);
  await join(page, "เจ้าของ");
  await page
    .getByRole("navigation", { name: "เลือกแหล่งวิดีโอ", exact: true })
    .locator('a[href$="/links"]')
    .click();
  await page.getByRole("button", { name: "เพิ่มวิดีโอ", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByLabel("วางลิงก์วิดีโอ")
    .fill("https://media.example.test/shared.webm");
  await dialog.getByRole("button", { name: "ตรวจลิงก์" }).click();
  await expect(dialog.getByRole("alert")).toContainText("ยืนยัน");
  expect(sourceWrites).toBe(0);
  await dialog
    .getByRole("checkbox", { name: "ฉันมีสิทธิ์ใช้งานและแชร์วิดีโอนี้กับสมาชิกในห้อง" })
    .check();
  const link = dialog.getByLabel("วางลิงก์วิดีโอ");
  const check = dialog.getByRole("button", { name: "ตรวจลิงก์", exact: true });
  const load = dialog.getByRole("button", { name: "โหลดเข้าห้อง", exact: true });
  const externalRequests: string[] = [];
  page.on("request", (request) => {
    if (
      /youtube|netflix/.test(new URL(request.url()).hostname) ||
      new URL(request.url()).pathname.endsWith(".m3u8")
    )
      externalRequests.push(request.url());
  });
  for (const [url, label] of [
    ["https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=1m", "YouTube"],
    ["https://www.netflix.com/title/123", "Netflix"],
    ["https://media.example.test/movie.m3u8", "ยังไม่รองรับ"],
  ] as const) {
    await link.fill(url);
    await check.click();
    await expect(dialog.getByRole("status")).toContainText(label);
    await expect(load).toBeDisabled();
  }
  expect(externalRequests).toEqual([]);
  await link.fill("https://media.example.test/delayed");
  await check.click();
  await expect.poll(() => Boolean(releaseProbe)).toBe(true);
  await link.fill("https://media.example.test/watch.html");
  await releaseProbe?.();
  await expect(load).toBeDisabled();
  await link.fill("https://media.example.test/watch.html");
  await check.click();
  await expect(dialog.getByRole("alert")).toContainText(
    "ไม่ดึงวิดีโอที่ซ่อนอยู่จากหน้าเว็บอื่น",
  );
  await link.fill("https://media.example.test/unavailable.mp4");
  await check.click();
  await expect(dialog.getByRole("alert")).toContainText("เปิดไม่ได้จากต้นทาง");
  await expect(load).toBeDisabled();
  await link.fill("https://media.example.test/watch");
  await check.click();
  await expect(dialog.getByRole("alert")).toContainText("ไม่ใช่ไฟล์วิดีโอ");
  expect(sourceWrites).toBe(0);
  await link.fill("https://media.example.test/asset?media=1#mp4/480p?x=1");
  await check.click();
  await expect(dialog.getByRole("status")).toContainText("ตรวจไฟล์ผ่านแล้ว");
  // Editing invalidates previous probe success; no stale reference can be loaded.
  await link.fill("https://media.example.test/asset?media=2#ignored");
  await expect(load).toBeDisabled();
  await check.click();
  await expect(load).toBeEnabled();
  await page.screenshot({
    path: test.info().outputPath("source-dialog.png"),
    fullPage: true,
  });
  expect(sourceWrites).toBe(0);
  await load.click();
  await expect(dialog).toHaveCount(0);
  expect(room.state.source?.ref).toBe(
    "https://media.example.test/asset?media=2",
  );
  await expect(
    page.getByRole("button", { name: "เล่นวิดีโอ", exact: true }),
  ).toBeEnabled();

  const context = await browser.newContext({
    viewport: { width: 360, height: 800 },
  });
  const viewer = await context.newPage();
  try {
    await configure(viewer, guest);
    await join(viewer, "เพื่อน");
    await expect(
      viewer.getByRole("button", { name: "เล่นวิดีโอ", exact: true }),
    ).toBeDisabled();
    await expect(
      viewer.getByRole("button", { name: "เพิ่มวิดีโอ", exact: true }),
    ).toHaveCount(0);
    await expect(viewer.locator("video")).toHaveJSProperty("readyState", 4);
    await page.getByRole("button", { name: "เล่นวิดีโอ", exact: true }).click();
    await expect.poll(() => room.state.status).toBe("playing");
    // This user gesture unlock is local: it must not publish a playback command.
    const unlock = viewer.getByRole("button", {
      name: "แตะเพื่อเล่น",
      exact: true,
    });
    await expect(unlock).toBeVisible();
    await viewer.screenshot({
      path: test.info().outputPath("autoplay-mobile.png"),
      fullPage: true,
    });
    await unlock.click();
    await expect(
      viewer.getByRole("button", { name: "อนุญาตเล่นในเครื่องนี้", exact: true }),
    ).toHaveCount(0);
    await expect.poll(() => playbackWrites).toBe(1);
    await expect(viewer.locator("video")).toHaveJSProperty("paused", false);
    // Intentional wait for the 500ms command throttle (not a media-readiness sleep).
    await page.waitForTimeout(550);
    await page.getByRole("button", { name: "หยุดวิดีโอ", exact: true }).click();
    await expect(viewer.locator("video")).toHaveJSProperty("paused", true);
    await page.waitForTimeout(550);
    const slider = page.getByRole("slider");
    await slider.focus();
    await slider.press("Home");
    for (let index = 0; index < 5; index++) await slider.press("ArrowRight");
    await expect(
      page.getByRole("button", { name: "ไปยังเวลา", exact: true }),
    ).toHaveCount(0);
    await expect.poll(() => playbackWrites).toBe(3);
    await expect.poll(() => room.state.position).toBeCloseTo(0.5, 1);
    // Native decoding is checked against the engine's 100ms paused deadband.
    await expect
      .poll(async () => {
        const position = await viewer
          .locator("video")
          .evaluate((element) =>
            element instanceof HTMLVideoElement ? element.currentTime : NaN,
          );
        return Math.abs(position - room.state.position);
      })
      .toBeLessThanOrEqual(0.11);
    expect(playbackWrites).toBe(3);
    expect(guestWrites).toBe(0);
    // Pointer dragging publishes once on release, never on each input event.
    await page.waitForTimeout(550);
    await slider.scrollIntoViewIfNeeded();
    const bounds = await slider.boundingBox();
    if (!bounds) throw new Error("Seek bar missing");
    await page.mouse.move(
      bounds.x + bounds.width * 0.2,
      bounds.y + bounds.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(
      bounds.x + bounds.width * 0.4,
      bounds.y + bounds.height / 2,
    );
    await page.mouse.move(
      bounds.x + bounds.width * 0.7,
      bounds.y + bounds.height / 2,
    );
    expect(playbackWrites).toBe(3);
    await page.mouse.up();
    await expect.poll(() => playbackWrites).toBe(4);
    expect(room.state.position).toBeGreaterThan(0.5);
    // Fullscreen belongs to each viewer and must never publish a shared command.
    await viewer.getByRole("button", { name: "เต็มจอ", exact: true }).click();
    await expect
      .poll(() => viewer.evaluate(() => Boolean(document.fullscreenElement)))
      .toBe(true);
    await expect(
      viewer.getByRole("group", { name: "ควบคุมวิดีโอ" }),
    ).toBeVisible();
    await viewer
      .getByRole("button", { name: "ออกจากเต็มจอ", exact: true })
      .click();
    await expect
      .poll(() => viewer.evaluate(() => document.fullscreenElement === null))
      .toBe(true);
    for (const viewport of [
      { width: 320, height: 740 },
      { width: 360, height: 800 },
      { width: 667, height: 375 },
      { width: 768, height: 1024 },
      { width: 1440, height: 900 },
    ]) {
      await viewer.setViewportSize(viewport);
      const fits = await viewer
        .getByRole("group", { name: "ควบคุมวิดีโอ" })
        .evaluate((element) => {
          const bar = element.getBoundingClientRect();
          const stage = element.parentElement!.getBoundingClientRect();
          return (
            bar.left >= stage.left &&
            bar.right <= stage.right &&
            bar.top >= stage.top &&
            bar.bottom <= stage.bottom &&
            document.documentElement.scrollWidth <= window.innerWidth
          );
        });
      expect(fits).toBe(true);
      if (viewport.width === 1440)
        await viewer.screenshot({
          path: test.info().outputPath("html5-desktop.png"),
          fullPage: true,
        });
    }
    await viewer.setViewportSize({ width: 360, height: 800 });
    await viewer
      .getByRole("button", { name: "โหมดแชทอย่างเดียว", exact: true })
      .click();
    await expect(viewer.locator("video")).toBeHidden();
    await expect(viewer.getByRole("log")).toBeVisible();
    await viewer
      .getByRole("button", { name: "กลับไปดูวิดีโอ", exact: true })
      .click();
    await expect(viewer.locator("video")).toBeVisible();
    await expect(viewer.locator("video")).toHaveJSProperty("paused", true);
    await expect(viewer.locator("video")).toHaveJSProperty("readyState", 4);
    await expect(viewer.getByText(/ออนไลน์ .*พร้อมดู 1 คน/)).toBeVisible();
    await viewer.evaluate(() => window.dispatchEvent(new Event("offline")));
    await expect(viewer.locator("video")).toHaveJSProperty("paused", true);
    await expect(viewer.locator("video")).toHaveJSProperty("readyState", 4);
    await viewer.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(
      viewer.getByRole("status").filter({ hasText: "เชื่อมต่อแล้ว" }),
    ).toBeVisible();
    await expect(viewer.locator("video")).toHaveJSProperty("readyState", 4);
    expect(playbackWrites).toBe(4);
    expect(guestWrites).toBe(0);
    await viewer.screenshot({
      path: test.info().outputPath("html5-mobile.png"),
      fullPage: true,
    });
  } finally {
    await context.close();
  }
});
