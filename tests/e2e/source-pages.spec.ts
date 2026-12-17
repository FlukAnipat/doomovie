import { expect, test, type Page } from "@playwright/test";
import { mockRoomSocket } from "./helpers/realtime";
import { mockAccountSession } from "./helpers/account";
import { apiDouble } from "./helpers/youtube";
import { queueDouble } from "./helpers/queue";
import { playbackStateSchema } from "@/lib/player/state";

test("screen sharing sends a synthetic captured tab to another member and stops capture without changing room membership", async ({
  page,
  browser,
}) => {
  const guestContext = await browser.newContext({
    viewport: page.viewportSize()!,
  });
  const guest = await guestContext.newPage();
  for (const target of [page, guest]) {
    await target.addInitScript(() => {
      const NativePeer = window.RTCPeerConnection;
      // Local loopback-only media test: no external STUN traffic.
      window.RTCPeerConnection = class extends NativePeer {
        constructor(configuration?: RTCConfiguration) {
          super({ iceServers: [] });
          (
            window as unknown as { testScreenPeer: RTCPeerConnection }
          ).testScreenPeer = this;
          (
            window as unknown as {
              testIceConfiguration: RTCConfiguration | undefined;
            }
          ).testIceConfiguration = configuration;
          // Exercise Safari-style streamless track delivery using actual media.
          this.addEventListener("track", (event) => {
            Object.defineProperty(event, "streams", { value: [] });
          });
        }
      };
      Object.defineProperty(navigator.mediaDevices, "getDisplayMedia", {
        configurable: true,
        value: async (options: DisplayMediaStreamOptions) => {
          (
            window as unknown as {
              testCaptureOptions: DisplayMediaStreamOptions;
            }
          ).testCaptureOptions = options;
          const canvas = document.createElement("canvas");
          canvas.width = 640;
          canvas.height = 360;
          const ctx = canvas.getContext("2d")!;
          let n = 0;
          const timer = setInterval(() => {
            ctx.fillStyle = n++ % 2 ? "#173f32" : "#285b88";
            ctx.fillRect(0, 0, 640, 360);
          }, 80);
          const stream = canvas.captureStream(15);
          (window as unknown as { testCapture: MediaStream }).testCapture =
            stream;
          stream
            .getVideoTracks()[0]!
            .addEventListener("ended", () => clearInterval(timer));
          return stream;
        },
      });
    });
  }
  const hostId = "00000000-0000-4000-8000-000000000001";
  const guestId = "00000000-0000-4000-8000-000000000002";
  let session: { id: string; owner: string } | null = null;
  const signals: {
    id: number;
    sender: string;
    recipient: string;
    kind: string;
    payload: unknown;
  }[] = [];
  const hostFixture = await fixture(page);
  await fixture(guest, true);
  for (const target of [page, guest]) {
    await target.route("**/api/screen/ice", (route) =>
      route.fulfill({
        json: {
          iceServers: [
            {
              urls: "turns:relay.example.com:443?transport=tcp",
              username: "temporary-test",
              credential: "test-only",
            },
          ],
          relayConfigured: true,
        },
      }),
    );
  }
  for (const [target, id] of [
    [page, hostId],
    [guest, guestId],
  ] as const) {
    await target.route("**/rest/v1/rpc/room_screen_status", (route) => {
      const input = route.request().postDataJSON();
      return route.fulfill({
        json: {
          allowed: true,
          members: [hostId, guestId],
          session,
          signals: signals.filter(
            (s) => s.recipient === id && s.id > input.p_after,
          ),
        },
      });
    });
    await target.route("**/rest/v1/rpc/start_room_screen", (route) => {
      expect(id).toBe(hostId);
      session = { id: "00000000-0000-4000-8000-000000000099", owner: hostId };
      return route.fulfill({ json: session.id });
    });
    await target.route("**/rest/v1/rpc/send_room_screen_signal", (route) => {
      const input = route.request().postDataJSON();
      expect(input.p_session_id).toBe(session?.id);
      signals.push({
        id: signals.length + 1,
        sender: id,
        recipient: input.p_recipient,
        kind: input.p_kind,
        payload: input.p_payload,
      });
      return route.fulfill({ json: true });
    });
    await target.route("**/rest/v1/rpc/stop_room_screen", (route) => {
      expect(id).toBe(hostId);
      session = null;
      return route.fulfill({ json: true });
    });
    if (target === page)
      await target
        .getByRole("navigation", { name: "เลือกแหล่งวิดีโอ" })
        .getByRole("link", { name: "แชร์จอ", exact: true })
        .click();
  }
  const start = page.getByRole("button", { name: "เริ่มแชร์จอ" });
  await expect(page.getByRole("combobox", { name: "คุณภาพการแชร์" })).toHaveCount(
    0,
  );
  await expect(
    page.getByRole("heading", { name: "แชร์จอ", exact: true }),
  ).toBeVisible();
  await expect(start).toBeEnabled();
  await start.click();
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { testCaptureOptions: DisplayMediaStreamOptions })
          .testCaptureOptions,
    ),
  ).toEqual({
    video: { frameRate: { ideal: 60, max: 60 } },
    audio: true,
  });
  await expect(page.getByRole("button", { name: "หยุดแชร์หน้าจอ" })).toBeVisible();
  await expect(
    guest
      .getByRole("navigation", { name: "เลือกแหล่งวิดีโอ" })
      .getByRole("link", { name: "YouTube", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await guest.getByRole("button", { name: "รับชมบนจอหลัก", exact: true }).click();
  await expect
    .poll(
      async () =>
        guest
          .locator('video[aria-label="ภาพหน้าจอที่แชร์"]')
          .evaluate((video) => (video as HTMLVideoElement).readyState),
      { timeout: 20000 },
    )
    .toBeGreaterThanOrEqual(2);
  await expect(
    guest.getByText("หน้าจอที่เจ้าของห้องแชร์", { exact: true }),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const peer = (
          window as unknown as { testScreenPeer: RTCPeerConnection }
        ).testScreenPeer;
        return peer
          .getSenders()
          .find((sender) => sender.track?.kind === "video")
          ?.getParameters();
      }),
    )
    .toMatchObject({
      degradationPreference: "maintain-resolution",
      encodings: [
        expect.objectContaining({
          maxBitrate: 30000000,
          scaleResolutionDownBy: 1,
        }),
      ],
    });
  await expect(
    guest.getByLabel("ภาพหน้าจอที่แชร์", { exact: true }),
  ).toHaveJSProperty("muted", true);
  for (const target of [page, guest])
    expect(
      await target.evaluate(
        () =>
          (window as unknown as { testIceConfiguration: RTCConfiguration })
            .testIceConfiguration,
      ),
    ).toEqual({
      iceServers: [
        {
          urls: "turns:relay.example.com:443?transport=tcp",
          username: "temporary-test",
          credential: "test-only",
        },
      ],
    });
  await guest
    .getByRole("button", { name: "เชื่อมต่อภาพใหม่", exact: true })
    .click();
  await expect
    .poll(
      () =>
        guest
          .getByLabel("ภาพหน้าจอที่แชร์", { exact: true })
          .evaluate((video) => (video as HTMLVideoElement).readyState),
      { timeout: 20000 },
    )
    .toBeGreaterThanOrEqual(2);
  await guest.evaluate(() => {
    Object.defineProperty(document, "fullscreenEnabled", {
      configurable: true,
      get: () => false,
    });
    Object.defineProperty(HTMLVideoElement.prototype, "webkitEnterFullscreen", {
      configurable: true,
      value: () => {
        throw new Error("Live stream native fullscreen unavailable");
      },
    });
  });
  await guest.getByRole("button", { name: "ขยายจอหลัก", exact: true }).click();
  await expect(
    guest.getByRole("region", { name: "จอหลักสำหรับแชร์หน้าจอ", exact: true }),
  ).toHaveAttribute("data-player-fullscreen", "true");
  await guest.getByRole("button", { name: "ออกจากเต็มจอ", exact: true }).click();
  await guest
    .getByRole("button", { name: "เปิดเสียงจอหลัก", exact: true })
    .click();
  await expect(
    guest.getByLabel("ภาพหน้าจอที่แชร์", { exact: true }),
  ).toHaveJSProperty("muted", false);
  await expect(
    guest
      .getByTestId("live-room-stage")
      .getByLabel("ภาพหน้าจอที่แชร์", { exact: true }),
  ).toBeVisible();
  await page
    .getByRole("navigation", { name: "เลือกแหล่งวิดีโอ" })
    .getByRole("link", { name: "YouTube", exact: true })
    .click();
  expect(
    await page.evaluate(
      () =>
        (
          window as unknown as { testCapture: MediaStream }
        ).testCapture.getVideoTracks()[0]?.readyState,
    ),
  ).toBe("live");
  await page
    .getByRole("navigation", { name: "เลือกแหล่งวิดีโอ" })
    .getByRole("link", { name: "แชร์จอ", exact: true })
    .click();
  await expect(page.getByRole("button", { name: "หยุดแชร์หน้าจอ" })).toBeVisible();
  await page.screenshot({
    path: test.info().outputPath("screen-share-source-menu.png"),
    fullPage: false,
  });
  await page
    .getByRole("navigation", { name: "เลือกแหล่งวิดีโอ" })
    .getByRole("link", { name: "YouTube", exact: true })
    .click();
  await page.getByRole("button", { name: "หยุดแชร์จอหลัก", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as unknown as { testCapture: MediaStream }).testCapture
          .getTracks()
          .every((track) => track.readyState === "ended"),
      ),
    )
    .toBe(true);
  await expect(guest.getByLabel("ภาพหน้าจอที่แชร์", { exact: true })).toHaveCount(
    0,
  );
  await expect(
    guest.getByRole("button", { name: "รับชมบนจอหลัก", exact: true }),
  ).toHaveCount(0);
  await expect(guest.locator("iframe")).toHaveCount(1);
  expect(hostFixture.counts.joins).toBe(1);
  await guestContext.close();
});

test("denied Chrome capture permission never publishes a room screen session", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, "getDisplayMedia", {
      configurable: true,
      value: async () => {
        throw new DOMException("Canceled", "NotAllowedError");
      },
    });
  });
  await fixture(page);
  let starts = 0;
  await page.route("**/rest/v1/rpc/room_screen_status", (route) =>
    route.fulfill({
      json: { allowed: true, session: null, signals: [], members: [] },
    }),
  );
  await page.route("**/rest/v1/rpc/start_room_screen", (route) => {
    starts++;
    return route.fulfill({ json: null });
  });
  await page
    .getByRole("navigation", { name: "เลือกแหล่งวิดีโอ" })
    .getByRole("link", { name: "แชร์จอ", exact: true })
    .click();
  const button = page.getByRole("button", { name: "เริ่มแชร์จอ" });
  await expect(button).toBeEnabled();
  await button.click();
  await expect(
    page
      .getByRole("region", { name: "แชร์แท็บและหน้าจอ", exact: true })
      .getByRole("alert"),
  ).toContainText("ยังไม่ได้อนุญาตแชร์หน้าจอ");
  await expect(button).toBeEnabled();
  expect(starts).toBe(0);
});

test("locked source menus are dimmed disabled buttons, not navigable links", async ({
  page,
}) => {
  const access = {
    youtube: true,
    movies: true,
    netflix: false,
    links: false,
    uploads: false,
    screen: true,
  };
  await fixture(page, false, true, access);
  const nav = page.getByRole("navigation", { name: "เลือกแหล่งวิดีโอ" });
  for (const name of ["Netflix", "ลิงก์อื่น ๆ", "อัปโหลดไฟล์"]) {
    const button = nav.getByRole("button", {
      name,
      exact: true,
    });
    await expect(button).toBeDisabled();
    expect(
      await button.evaluate((el) => Number(getComputedStyle(el).opacity)),
    ).toBeLessThan(0.6);
  }
  await expect(
    nav.getByRole("link", { name: "แชร์จอ", exact: true }),
  ).toBeVisible();
  await expect(nav).not.toContainText(/ล็อก|ล็อค|เร็ว|ยังไม่เปิด/);
  access.links = true;
  await expect(
    nav.getByRole("link", { name: "ลิงก์อื่น ๆ", exact: true }),
  ).toBeVisible({ timeout: 12000 });
  access.links = false;
  await expect(
    nav.getByRole("button", { name: "ลิงก์อื่น ๆ", exact: true }),
  ).toBeDisabled({ timeout: 12000 });
  await page.goto("/room/ABCDEFG2/links");
  await expect(
    page.getByRole("region", { name: "สถานะการใช้งานฟังก์ชัน" }),
  ).toContainText("ฟังก์ชันนี้ไม่พร้อมใช้งานชั่วคราว");
  await expect(page.getByLabel("วางลิงก์ไฟล์วิดีโอ", { exact: true })).toHaveCount(
    0,
  );
});

test("an absent optional source policy does not disable an unlocked YouTube menu", async ({
  page,
}) => {
  await fixture(page, false, true, {
    youtube: true,
    movies: false,
    netflix: false,
    links: false,
    uploads: false,
  });
  const nav = page.getByRole("navigation", { name: "เลือกแหล่งวิดีโอ" });
  await expect(
    nav.getByRole("link", { name: "YouTube", exact: true }),
  ).toBeVisible();
  await expect(
    nav.getByRole("button", { name: "แชร์จอ", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("list", { name: "ผลค้นหา YouTube" }).getByRole("listitem"),
  ).toHaveCount(4);
});

test("a failed background access refresh preserves the active search, but a confirmed lock still closes it", async ({
  page,
}) => {
  await fixture(page);
  const input = page.getByLabel("ค้นหาใน YouTube", { exact: true });
  await input.fill("music");
  await expect(
    page.getByRole("list", { name: "ผลค้นหา YouTube" }).getByRole("listitem"),
  ).toHaveCount(1);
  let reads = 0;
  let locked = false;
  await page.route("**/rest/v1/rpc/my_source_access", (route) =>
    ++reads === 1
      ? route.fulfill({ status: 503, json: { code: "unavailable" } })
      : route.fulfill({ json: { youtube: !locked } }),
  );
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(() => reads).toBeGreaterThanOrEqual(2);
  await expect(input).toHaveValue("music");
  locked = true;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(input).toHaveCount(0);
  await expect(
    page
      .getByRole("navigation", { name: "เลือกแหล่งวิดีโอ" })
      .getByRole("button", { name: "YouTube", exact: true }),
  ).toBeDisabled();
});

test("source policy read failures can be retried and are never mislabeled as an admin lock", async ({
  page,
}) => {
  await fixture(page);
  let failed = true;
  await page.route("**/rest/v1/rpc/my_source_access", (route) =>
    failed
      ? route.fulfill({ status: 503, json: { code: "unavailable" } })
      : route.fulfill({
          json: {
            youtube: true,
            movies: false,
            netflix: false,
            links: false,
            uploads: false,
            screen: false,
          },
        }),
  );
  await page.reload();
  const status = page.getByRole("region", { name: "สถานะการใช้งานฟังก์ชัน" });
  await expect(status).toContainText("ตรวจสอบสถานะบริการไม่สำเร็จ");
  await expect(
    page
      .getByRole("navigation", { name: "เลือกแหล่งวิดีโอ" })
      .getByRole("button", { name: "YouTube", exact: true }),
  ).toBeDisabled();
  failed = false;
  await page.getByRole("button", { name: "ตรวจสถานะอีกครั้ง" }).click();
  await expect(
    page
      .getByRole("navigation", { name: "เลือกแหล่งวิดีโอ" })
      .getByRole("link", { name: "YouTube", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("list", { name: "ผลค้นหา YouTube" }).getByRole("listitem"),
  ).toHaveCount(4);
});

test("real-room entry ignores another account's cached nickname and uses the current profile identity", async ({
  page,
}) => {
  const { room } = await fixture(page);
  await page.route("**/rest/v1/rpc/my_profile", (route) =>
    route.fulfill({
      json: {
        username: "source_host",
        displayName: "Fluk",
        role: "user",
        avatarPath: null,
        avatarUpload: true,
        announcement: "",
      },
    }),
  );
  await page.route("**/rest/v1/rpc/join_room", (route) => {
    expect(route.request().postDataJSON().p_nickname).toBe("Fluk");
    return route.fulfill({ json: room });
  });
  await page.route("**/rest/v1/room_members?**", (route) =>
    route.fulfill({
      json: [
        {
          room_id: room.id,
          user_id: room.host_id,
          nickname: "Fluk",
          can_play: true,
          joined_at: new Date().toISOString(),
          last_seen_at: new Date().toISOString(),
          left_at: null,
        },
      ],
    }),
  );
  await page.evaluate(() => localStorage.setItem("doomovie.nickname", "test"));
  await page.reload();
  await expect(page.getByText("คุณคือ Fluk", { exact: false })).toBeVisible();
  await expect(
    page.getByRole("complementary", { name: "คนในห้อง" }),
  ).toContainText("Fluk");
  await expect(
    page.getByRole("complementary", { name: "คนในห้อง" }),
  ).not.toContainText("test");
  await page.getByLabel("ข้อความแชท", { exact: true }).fill("ทดสอบชื่อบัญชี");
  await page.getByRole("button", { name: "ส่งข้อความ", exact: true }).click();
  await expect(page.getByRole("log", { name: "ข้อความในห้อง" })).toContainText(
    "Fluk",
  );
});

test("owner can opt into a three-song random continuation for an empty room", async ({
  page,
}) => {
  const { room } = await fixture(page);
  room.state = {
    ...room.state,
    source: null,
    status: "paused",
    position: 0,
    rev: room.state.rev + 1,
  };
  let mode = { enabled: false, revision: 0 };
  let claims = 0;
  await page.route("**/rest/v1/rpc/room_random_mode", (route) => {
    const input = route.request().postDataJSON();
    if (typeof input.p_enabled === "boolean") {
      expect(input.p_revision).toBe(mode.revision);
      mode = { enabled: input.p_enabled, revision: mode.revision + 1 };
    }
    return route.fulfill({ json: mode });
  });
  await page.route("**/rest/v1/rpc/claim_room_random", (route) => {
    claims++;
    return route.fulfill({ json: "00000000-0000-4000-8000-000000000088" });
  });
  await page.reload();
  const button = page.getByRole("button", { name: "สุ่มเพลงต่อ", exact: true });
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await button.click();
  await expect(
    page.getByRole("region", { name: "คิววิดีโอของห้อง" }).locator("ol li"),
  ).toHaveCount(2);
  expect(claims).toBe(1);
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "false");
});

test("heart bookmarks persist per account without queuing and favorites can later be enqueued or removed", async ({
  page,
}) => {
  let favorites: { videoId: string; title: string; channel: string }[] = [];
  const { counts } = await fixture(page);
  await page.route("**/rest/v1/rpc/my_video_favorites", (route) =>
    route.fulfill({ json: { items: favorites } }),
  );
  await page.route("**/rest/v1/rpc/set_video_favorite", (route) => {
    const input = route.request().postDataJSON();
    expect(input).not.toHaveProperty("user_id");
    favorites = input.p_favorite
      ? [
          {
            videoId: input.p_video_id,
            title: input.p_title,
            channel: input.p_channel,
          },
        ]
      : [];
    return route.fulfill({ json: { items: favorites } });
  });
  await page.reload();
  const results = page.getByRole("list", { name: "ผลค้นหา YouTube" });
  const heart = results
    .getByRole("button", { name: /^บันทึกรายการโปรด:/ })
    .first();
  await expect(heart).toBeEnabled();
  const before = counts.writes;
  await heart.click();
  await expect(
    results.getByRole("button", { name: /^นำออกจากรายการโปรด:/ }),
  ).toHaveCount(1);
  expect(counts.writes).toBe(before);
  await page
    .getByRole("button", { name: "รายการโปรดของฉัน", exact: true })
    .click();
  const saved = page.getByRole("list", {
    name: "รายการโปรดของฉัน",
    exact: true,
  });
  await expect(saved.getByRole("listitem")).toHaveCount(1);
  await page.reload();
  await page
    .getByRole("button", { name: "รายการโปรดของฉัน", exact: true })
    .click();
  await expect(saved.getByRole("listitem")).toHaveCount(1);
  await saved.getByRole("button", { name: "+ เข้าคิว", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "คิววิดีโอของห้อง" }).locator("ol li"),
  ).toHaveCount(1);
  await saved.getByRole("button", { name: /^นำออกจากรายการโปรด:/ }).click();
  await expect(saved.getByRole("listitem")).toHaveCount(0);
});

test("queued song requesters use shared display name, avatar and equipped effects", async ({
  page,
}) => {
  const { room } = await fixture(page);
  await page.route("**/rest/v1/rpc/room_account_profiles", (route) =>
    route.fulfill({
      json: [
        {
          userId: room.host_id,
          displayName: "Fluk",
          avatarPath: `${room.host_id}/avatar.webp`,
          color: "mint",
          frame: "gold",
          effect: "glow",
        },
      ],
    }),
  );
  await page.route("**/storage/v1/object/sign/avatars/**", (route) =>
    route.fulfill({
      json: { signedURL: "/object/sign/avatars/avatar.webp?token=local" },
    }),
  );
  await page.route(
    "**/storage/v1/object/sign/avatars/avatar.webp?**",
    (route) =>
      route.fulfill({
        contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect width="24" height="24" fill="#326747"/></svg>',
      }),
  );
  await page.reload();
  await page
    .getByRole("list", { name: "ผลค้นหา YouTube" })
    .getByRole("button", { name: "+ เข้าคิว", exact: true })
    .first()
    .click();
  const queue = page.getByRole("region", { name: "คิววิดีโอของห้อง" });
  await expect(queue).toContainText("Fluk");
  const person = queue.getByText("Fluk", { exact: true });
  expect(
    await person.evaluate((el) => getComputedStyle(el).textShadow),
  ).not.toBe("none");
  expect(await person.evaluate((el) => getComputedStyle(el).color)).toBe(
    "rgb(112, 237, 199)",
  );
  await page.setViewportSize({ width: 1440, height: 1000 });
  await expect(
    page.getByRole("complementary", { name: "คนในห้อง" }).locator("img"),
  ).toHaveCount(1);
  await expect(
    page.getByRole("button", { name: "ขยายภาพ MV", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "ดูเต็มจอ", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => !!document.fullscreenElement))
    .toBe(true);
  await page.evaluate(() => document.exitFullscreen());
  const songTitle = page
    .getByRole("region", { name: "เครื่องเล่นวิดีโอ" })
    .locator("h2")
    .first();
  expect(
    await songTitle.evaluate((el) => el.clientHeight >= el.scrollHeight - 1),
  ).toBe(true);
});

test("new cosmetic styles appear on room requesters without overriding name color or reduced motion", async ({
  page,
}) => {
  const { room } = await fixture(page);
  await page.route("**/rest/v1/rpc/room_account_profiles", (route) =>
    route.fulfill({
      json: [
        {
          userId: room.host_id,
          displayName: "สมาชิกออโรร่า",
          avatarPath: null,
          color: "rose",
          frame: "royal",
          effect: "celestial",
        },
      ],
    }),
  );
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await page
    .getByRole("list", { name: "ผลค้นหา YouTube" })
    .getByRole("button", { name: "+ เข้าคิว", exact: true })
    .first()
    .click();
  const person = page
    .getByRole("region", { name: "คิววิดีโอของห้อง" })
    .getByText("สมาชิกออโรร่า", { exact: true });
  await expect(person).toHaveCSS("color", "rgb(255, 181, 223)");
  await expect(person).toHaveCSS("animation-name", "none");
  await expect(person).not.toHaveCSS("text-shadow", "none");
});

test("long song details fit without an inner scrollbar and borrow height from the queue", async ({
  page,
}) => {
  const { room } = await fixture(page);
  const title =
    "Medley รวมมิตรเพลงช้า PALMY - ศิลปิน โจอี้ ภูวศิษฐ์, Instinct, เล็ก พงษธร, Uefa Hari [#genieSeason]";
  room.state = {
    ...room.state,
    source: { provider: "youtube", ref: "abcdefghijk", title },
  };
  await page.reload();
  const heading = page.getByRole("heading", { name: title, exact: true });
  const details = heading.locator("..");
  const queue = page.getByRole("region", { name: "คิววิดีโอของห้อง", exact: true });
  for (const { width, height } of [
    { width: 1920, height: 900 },
    { width: 1440, height: 900 },
    { width: 1366, height: 900 },
    { width: 1280, height: 900 },
    { width: 390, height: 900 },
    { width: 320, height: 640 },
    { width: 844, height: 390 },
    { width: 1024, height: 768 },
  ]) {
    await page.setViewportSize({ width, height });
    await expect(heading).toBeVisible();
    const geometry = await details.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return {
        overflow: getComputedStyle(element).overflowY,
        fits: element.scrollHeight <= element.clientHeight + 1,
        actionsFit: [...element.querySelectorAll("button")].every((button) => {
          const rect = button.getBoundingClientRect();
          return rect.top >= bounds.top && rect.bottom <= bounds.bottom + 1;
        }),
        bottom: bounds.bottom,
      };
    });
    expect(geometry.overflow, `details at ${width}px`).toBe("visible");
    expect(geometry.fits).toBe(true);
    expect(geometry.actionsFit).toBe(true);
    if (width >= 1440) {
      const video = await page.locator("iframe").boundingBox();
      const overview = await details.boundingBox();
      expect(Math.abs(video!.height - overview!.height)).toBeLessThanOrEqual(3);
      expect(video!.width / video!.height).toBeGreaterThan(1.2);
      expect(video!.width / video!.height).toBeLessThanOrEqual(1.8);
    }
    const queued = await queue.boundingBox();
    expect(queued!.y).toBeGreaterThanOrEqual(geometry.bottom);
    await expect(
      details.getByRole("button", { name: "ดูเต็มจอ", exact: true }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});

test("YouTube search loads fifty results and appends relevant pages without duplicates or replacing results on failure", async ({
  page,
}) => {
  await fixture(page);
  let fail = true;
  await page.route("**/api/youtube/search?**", (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.has("pageToken") && fail)
      return route.fulfill({ status: 503, json: { error: "ค้นหาขัดข้องชั่วคราว" } });
    const start = url.searchParams.has("pageToken") ? 45 : 0;
    return route.fulfill({
      json: {
        items: Array.from(
          { length: url.searchParams.get("q") === "jazz" ? 1 : 50 },
          (_, index) => ({
            videoId: `video${String(start + index).padStart(6, "0")}`,
            title: `Rock song ${start + index}`,
            channel: "Artist",
          }),
        ),
        ...(start === 0 && url.searchParams.get("q") !== "jazz"
          ? { nextPageToken: "CAUQAA" }
          : {}),
      },
    });
  });
  await page.getByLabel("ค้นหาใน YouTube", { exact: true }).fill("rock");
  const results = page.getByRole("list", { name: "ผลค้นหา YouTube" });
  await expect(results.getByRole("listitem")).toHaveCount(50);
  await page.getByRole("button", { name: "โหลดผลลัพธ์เพิ่ม", exact: true }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "ค้นหาขัดข้องชั่วคราว" }),
  ).toBeVisible();
  await expect(results.getByRole("listitem")).toHaveCount(50);
  fail = false;
  await page.getByRole("button", { name: "โหลดผลลัพธ์เพิ่ม", exact: true }).click();
  await expect(results.getByRole("listitem")).toHaveCount(95);
  await expect(
    page.getByRole("button", { name: "โหลดผลลัพธ์เพิ่ม", exact: true }),
  ).toHaveCount(0);
  await page.getByLabel("ค้นหาใน YouTube", { exact: true }).fill("jazz");
  await expect(results.getByRole("listitem")).toHaveCount(1);
});

test("favorites categories can be created, renamed and selected without losing saved songs", async ({
  page,
}) => {
  await fixture(page);
  const library: {
    items: { videoId: string; title: string; channel: string }[];
    collections: { id: string; name: string }[];
    members: { collectionId: string; videoId: string }[];
  } = { items: [], collections: [], members: [] };
  const collectionId = "b2900000-0000-4000-8000-000000000001";
  await page.route("**/rest/v1/rpc/my_video_favorites", (route) =>
    route.fulfill({ json: library }),
  );
  await page.route("**/rest/v1/rpc/create_favorite_collection", (route) => {
    expect(route.request().postDataJSON()).toEqual({ p_name: "เพลง Rock" });
    library.collections = [
      { id: collectionId, name: "เพลง Rock" },
      { id: "b2900000-0000-4000-8000-000000000002", name: "Chill" },
    ];
    return route.fulfill({ json: library });
  });
  await page.route("**/rest/v1/rpc/set_favorite_collection_video", (route) => {
    const input = route.request().postDataJSON();
    expect(input).not.toHaveProperty("user_id");
    library.items = [
      {
        videoId: input.p_video_id,
        title: input.p_title,
        channel: input.p_channel,
      },
    ];
    library.members = input.p_selected
      ? [{ collectionId: input.p_collection_id, videoId: input.p_video_id }]
      : [];
    return route.fulfill({ json: library });
  });
  await page.reload();
  const results = page.getByRole("list", { name: "ผลค้นหา YouTube" });
  const dropdown = results
    .getByRole("button", { name: /^เลือกหมวดรายการโปรด:/ })
    .first();
  await dropdown.click();
  await page
    .getByRole("menuitem", { name: "สร้างหมวดใหม่", exact: true })
    .click();
  await page.getByLabel("ชื่อหมวด", { exact: true }).fill("เพลง Rock");
  await page.getByRole("button", { name: "สร้างหมวด", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await dropdown.click();
  await page
    .getByRole("menuitemcheckbox", { name: "เพลง Rock", exact: true })
    .click();
  await expect(
    page.getByRole("menuitemcheckbox", { name: "เพลง Rock", exact: true }),
  ).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(
    results.getByRole("button", { name: /^นำออกจากรายการโปรด:/ }),
  ).toHaveCount(1);
  await page
    .getByRole("button", { name: "รายการโปรดของฉัน", exact: true })
    .click();
  await page
    .getByLabel("หมวดรายการโปรด", { exact: true })
    .selectOption(collectionId);
  const favorites = page.getByRole("list", {
    name: "รายการโปรดของฉัน",
    exact: true,
  });
  await expect(favorites.getByRole("listitem")).toHaveCount(1);
  const membersBefore = structuredClone(library.members);
  let renames = 0;
  await page.route("**/rest/v1/rpc/rename_favorite_collection", (route) => {
    renames++;
    expect(route.request().postDataJSON()).toEqual({
      p_collection_id: collectionId,
      p_name: "เพลงร็อก",
      p_expected_name: "เพลง Rock",
    });
    if (renames === 1)
      return route.fulfill({
        status: 503,
        json: { code: "unavailable", message: "private details" },
      });
    library.collections[0]!.name = "เพลงร็อก";
    return route.fulfill({ json: library });
  });
  await page.getByRole("button", { name: "แก้ไขชื่อหมวด", exact: true }).click();
  await expect(page.getByLabel("ชื่อหมวดใหม่", { exact: true })).toHaveValue(
    "เพลง Rock",
  );
  await page.getByLabel("ชื่อหมวดใหม่", { exact: true }).fill("ไม่บันทึก");
  await page.getByRole("button", { name: "ยกเลิก", exact: true }).click();
  expect(renames).toBe(0);
  await expect(page.getByLabel("หมวดรายการโปรด", { exact: true })).toHaveValue(
    collectionId,
  );
  await page.getByRole("button", { name: "แก้ไขชื่อหมวด", exact: true }).click();
  await page.getByLabel("ชื่อหมวดใหม่", { exact: true }).fill("chill");
  await page.getByRole("button", { name: "บันทึกชื่อหมวด", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "มีหมวดชื่อนี้แล้ว",
  );
  expect(renames).toBe(0);
  await page.getByLabel("ชื่อหมวดใหม่", { exact: true }).fill(" เพลงร็อก ");
  await page.getByRole("button", { name: "บันทึกชื่อหมวด", exact: true }).click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
    "บันทึกหมวดรายการโปรดไม่สำเร็จ",
  );
  await expect(page.getByLabel("ชื่อหมวดใหม่", { exact: true })).toHaveValue(
    " เพลงร็อก ",
  );
  await page.getByRole("button", { name: "บันทึกชื่อหมวด", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByLabel("หมวดรายการโปรด", { exact: true })).toHaveValue(
    collectionId,
  );
  expect(library.members).toEqual(membersBefore);
  await expect(favorites.getByRole("listitem")).toHaveCount(1);
  await page.reload();
  await page
    .getByRole("button", { name: "รายการโปรดของฉัน", exact: true })
    .click();
  await page
    .getByLabel("หมวดรายการโปรด", { exact: true })
    .selectOption(collectionId);
  await expect(favorites.getByRole("listitem")).toHaveCount(1);
  await favorites.getByRole("button", { name: /^เลือกหมวดรายการโปรด:/ }).click();
  await page.getByRole("menuitem", { name: "แก้ไขชื่อหมวด", exact: true }).click();
  await page
    .getByLabel("หมวดที่ต้องการแก้ไข", { exact: true })
    .selectOption("b2900000-0000-4000-8000-000000000002");
  await expect(page.getByLabel("ชื่อหมวดใหม่", { exact: true })).toHaveValue(
    "Chill",
  );
  await page.getByRole("button", { name: "ยกเลิก", exact: true }).click();
  expect(renames).toBe(2);
  await favorites.getByRole("button", { name: /^เลือกหมวดรายการโปรด:/ }).click();
  await page
    .getByRole("menuitemcheckbox", { name: "เพลงร็อก", exact: true })
    .click();
  await page.keyboard.press("Escape");
  await expect(favorites.getByRole("listitem")).toHaveCount(0);
  await page.getByLabel("หมวดรายการโปรด", { exact: true }).selectOption("all");
  await expect(favorites.getByRole("listitem")).toHaveCount(1);
});

test("iPhone-style fullscreen fallback fills the viewport and exits without replacing YouTube or writing room state", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    Object.defineProperty(document, "fullscreenEnabled", {
      configurable: true,
      get: () => false,
    });
  });
  const { room } = await fixture(page);
  const iframe = await page.locator("iframe").elementHandle();
  const revision = room.state.rev;
  const enter = page.getByRole("button", { name: "ดูเต็มจอ", exact: true });
  await enter.click();
  const stage = page.getByTestId("live-room-stage");
  await expect(stage).toHaveAttribute("data-player-fullscreen", "true");
  const box = await stage.boundingBox();
  expect(box?.x).toBe(0);
  expect(box?.y).toBe(0);
  expect(box?.width).toBe(390);
  expect(box?.height).toBe(844);
  const frameBox = await page.locator("iframe").boundingBox();
  expect(frameBox?.height).toBe(844);
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(stage).toHaveCSS("height", "390px");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "ออกจากเต็มจอ", exact: true }).click();
  await expect(stage).not.toHaveAttribute("data-player-fullscreen", "true");
  expect(await page.evaluate(() => document.body.style.overflow)).not.toBe(
    "hidden",
  );
  await enter.click();
  await page.keyboard.press("Escape");
  await expect(stage).not.toHaveAttribute("data-player-fullscreen", "true");
  expect(await iframe!.evaluate((element) => element.isConnected)).toBe(true);
  expect(room.state.rev).toBe(revision);
});

test("member statistics opens over the room without remounting playback or changing membership", async ({
  page,
}) => {
  const { room, counts } = await fixture(page);
  await page.route("**/rest/v1/rpc/my_statistics_access", (route) =>
    route.fulfill({ json: { statistics: true, appTime: true } }),
  );
  await page.route("**/rest/v1/rpc/member_statistics", (route) =>
    route.fulfill({
      json: {
        total: 1,
        items: [
          {
            displayName: "สมาชิกห้อง",
            self: true,
            seconds: 1800,
            songs: 1,
            genre: "",
            artist: "",
          },
        ],
      },
    }),
  );
  const iframe = await page.locator("iframe").elementHandle();
  const revision = room.state.rev;
  const joins = counts.joins;
  const url = page.url();
  await page.getByRole("button", { name: "โปรไฟล์", exact: true }).click();
  await page.getByRole("menuitem", { name: "สถิติสมาชิก", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "สถิติสมาชิก" });
  await expect(dialog).toContainText("30 นาที");
  await expect(page).toHaveURL(url);
  await dialog.getByRole("button", { name: "ปิดหน้าต่าง" }).click();
  expect(await iframe!.evaluate((element) => element.isConnected)).toBe(true);
  expect(room.state.rev).toBe(revision);
  expect(counts.joins).toBe(joins);
});

test("the room has no PiP help or floating player controls and retains its main iframe", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await fixture(page);
  const iframe = await page.locator("iframe").elementHandle();
  await expect(
    page.getByRole("button", { name: "ตัวเล่นลอย", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "วิธีเปิดภาพลอย PiP", exact: true }),
  ).toHaveCount(0);
  await page.getByTestId("live-room-scroll").evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect(
    page.getByRole("button", { name: "ปิดตัวเล่นลอย", exact: true }),
  ).toHaveCount(0);
  expect(
    await page
      .locator("iframe")
      .evaluate((element) => getComputedStyle(element.parentElement!).position),
  ).not.toBe("fixed");
  expect(await iframe!.evaluate((element) => element.isConnected)).toBe(true);
});

// Headless browsers vary in native PiP support. Use a real second document
// for layout, events and teardown, and keep both provider scripts local.
async function playerWindowFixture(
  page: Page,
  guest = false,
  autoplay:
    "allowed" | "allowed-muted" | "provider-blocked" = "provider-blocked",
) {
  await page.context().route("https://www.youtube.com/**", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: `window.__blockAutoplayOnce = ${autoplay === "provider-blocked"};\n${apiDouble}`,
    }),
  );
  await page.context().addInitScript(
    (policy) => {
      Object.defineProperty(navigator, "getAutoplayPolicy", {
        configurable: true,
        value: () => policy,
      });
      Object.defineProperty(navigator, "mediaSession", {
        configurable: true,
        value: {
          setActionHandler(
            action: string,
            handler: MediaSessionActionHandler | null,
          ) {
            if (action === "enterpictureinpicture")
              (
                window as unknown as {
                  enterPiP: MediaSessionActionHandler | null;
                }
              ).enterPiP = handler;
          },
        },
      });
      Object.defineProperty(window, "documentPictureInPicture", {
        configurable: true,
        value: {
          requestWindow: async ({
            width,
            height,
          }: {
            width: number;
            height: number;
          }) =>
            window.open(
              "about:blank",
              "_blank",
              `popup,width=${width},height=${height}`,
            ),
        },
      });
    },
    autoplay === "allowed-muted" ? "allowed-muted" : "allowed",
  );
  const result = await fixture(page, guest, false, undefined, !guest);
  const handlerReady = () =>
    page.evaluate(
      () =>
        typeof (window as unknown as { enterPiP?: unknown }).enterPiP ===
        "function",
    );
  return {
    ...result,
    handlerReady,
    hide: async () => {
      await expect.poll(handlerReady).toBe(true);
      const popup = page.waitForEvent("popup");
      await page.evaluate(() => {
        const { enterPiP } = window as unknown as {
          enterPiP: (details: { enterPictureInPictureReason: string }) => void;
        };
        Object.defineProperty(document, "visibilityState", {
          value: "hidden",
          configurable: true,
        });
        document.dispatchEvent(new Event("visibilitychange"));
        enterPiP({ enterPictureInPictureReason: "contentoccluded" });
        enterPiP({ enterPictureInPictureReason: "contentoccluded" });
      });
      const view = await popup;
      const shell = view.frameLocator('iframe[title="ตัวเล่น doomovie"]');
      return {
        view,
        shell,
        activate: shell.getByRole("button", { name: /เล่นในหน้าต่างนี้/ }),
      };
    },
    open: async () => {
      const popup = page.waitForEvent("popup");
      await page.getByRole("button", { name: "ฟังต่อเมื่อพับจอ" }).click();
      const view = await popup;
      await expect(view).toHaveURL(/\/player-window\.html$/);
      const player = view.locator("main iframe");
      await expect(player).toHaveCount(1);
      await expect(page.locator("iframe")).toHaveCount(0);
      return { view, shell: view, player };
    },
  };
}

test("automatic mini player opens once for audible playback and returns to the room on visibility", async ({
  page,
}) => {
  const { counts, handlerReady, hide } = await playerWindowFixture(
    page,
    false,
    "allowed",
  );
  const frame = page.locator("iframe");
  await expect(frame).toHaveAttribute("data-state", "cued");
  expect(await handlerReady()).toBe(false);
  await expect(page.getByRole("button", { name: "ฟังต่อเมื่อพับจอ" })).toHaveText(
    "",
  );
  await page.getByRole("button", { name: "เล่นทั้งห้อง", exact: true }).click();
  await expect(frame).toHaveAttribute("data-state", "playing");
  await expect.poll(handlerReady).toBe(true);
  await page.getByRole("button", { name: "ปิดเสียงเฉพาะเครื่อง" }).click();
  await expect.poll(handlerReady).toBe(false);
  await page.getByRole("button", { name: "เปิดเสียงเฉพาะเครื่อง" }).click();
  const { view, shell } = await hide();
  const player = shell.locator("main iframe");
  await expect(frame).toHaveCount(0);
  expect(page.context().pages()).toHaveLength(2);
  await expect(player).toHaveAttribute("data-state", "playing");
  await expect(player).toHaveAttribute("data-muted", "false");
  await expect(shell.getByRole("button")).toHaveCount(0);
  const area = await shell.locator("main").boundingBox();
  expect(area!.width).toBeGreaterThanOrEqual(200);
  expect(area!.width).toBeLessThanOrEqual(260);
  expect(area!.height).toBeGreaterThanOrEqual(200);
  expect(area!.height).toBeLessThanOrEqual(201);
  await page.evaluate(() => {
    delete (document as unknown as Record<string, unknown>).visibilityState;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect.poll(() => view.isClosed()).toBe(true);
  await expect(frame).toHaveAttribute("data-state", "playing");
  await expect.poll(handlerReady).toBe(true);
  expect(counts.joins).toBe(1);
  expect(counts.writes).toBe(1);
});

test("automatic mini player waits for audio permission without interrupting the playing iframe", async ({
  page,
}) => {
  const { counts, hide } = await playerWindowFixture(
    page,
    false,
    "allowed-muted",
  );
  const frame = page.locator("iframe");
  await page.getByRole("button", { name: "เล่นทั้งห้อง", exact: true }).click();
  await expect(frame).toHaveAttribute("data-state", "playing");
  const original = await frame.elementHandle();
  const { shell, activate } = await hide();
  await expect(activate).toBeVisible();
  await expect(shell.locator("main iframe")).toHaveCount(0);
  await expect
    .poll(async () => Number(await frame.getAttribute("data-position")))
    .toBeGreaterThan(2);
  expect(await original!.evaluate((el) => el.isConnected)).toBe(true);
  await expect(frame).toHaveAttribute("data-state", "playing");
  await expect(frame).toHaveAttribute("data-muted", "false");
  await activate.click();
  await expect(frame).toHaveCount(0);
  const player = shell.locator("main iframe");
  await expect(player).toHaveAttribute("data-state", "playing");
  expect(Number(await player.getAttribute("data-load-start"))).toBeGreaterThan(
    2,
  );
  await expect(player).toHaveAttribute("data-muted", "false");
  await expect(activate).toHaveCount(0);
  expect(counts.joins).toBe(1);
  expect(counts.writes).toBe(1);
});

test("a song ending before mini player permission advances once when the listener accepts", async ({
  page,
}) => {
  const { counts, hide } = await playerWindowFixture(
    page,
    false,
    "allowed-muted",
  );
  const panel = page.getByRole("region", { name: "หน้า YouTube", exact: true });
  await panel
    .getByLabel("วางลิงก์ YouTube", { exact: true })
    .fill("https://youtu.be/lmnopqrstuv");
  await panel.getByRole("button", { name: "เข้าคิว", exact: true }).click();
  await expect(
    page
      .getByRole("region", { name: "คิววิดีโอของห้อง", exact: true })
      .locator("li"),
  ).toHaveCount(1);
  await page.getByRole("button", { name: "เล่นทั้งห้อง", exact: true }).click();
  await expect(page.locator("iframe")).toHaveAttribute("data-state", "playing");
  const { shell, activate } = await hide();
  await expect(activate).toBeVisible();
  await page.evaluate(() => {
    (
      window as unknown as { __youtubePlayers: { finish(): void }[] }
    ).__youtubePlayers[0]!.finish();
  });
  await expect(page).toHaveTitle(/^⏸ รอเล่น: เพลงถัดไป/);
  expect(counts.writes).toBe(1);
  const approval = Promise.withResolvers<void>();
  await page.route("**/rpc/advance_room_queue", async (route) => {
    await approval.promise;
    await route.fallback();
  });
  const advancing = page.waitForRequest("**/rpc/advance_room_queue");
  await activate.click();
  const request = await advancing;
  expect(request.postDataJSON().p_finished).toBe(true);
  const player = shell.locator("main iframe");
  // The old song must not start again while the server checks the revision.
  try {
    await expect(player).toHaveCount(0);
  } finally {
    approval.resolve();
  }
  await expect(player).toHaveAttribute("data-video-id", "lmnopqrstuv");
  await expect(player).toHaveAttribute("data-state", "playing");
  expect(counts.writes).toBe(2);
});

test("automatic mini player rejection or a quick switch back leaves the inline player untouched", async ({
  page,
}) => {
  const { counts, handlerReady } = await playerWindowFixture(page);
  await page.getByRole("button", { name: "เล่นทั้งห้อง", exact: true }).click();
  const frame = page.locator("iframe");
  await expect(frame).toHaveAttribute("data-state", "playing");
  const original = await frame.elementHandle();
  await expect.poll(handlerReady).toBe(true);
  await page.evaluate(async () => {
    const win = window as unknown as {
      enterPiP: (details: { reason: string }) => void;
      documentPictureInPicture: { requestWindow: () => Promise<Window> };
    };
    win.documentPictureInPicture.requestWindow = async () => {
      throw new DOMException("Denied", "NotAllowedError");
    };
    win.enterPiP({ reason: "contentoccluded" });
    await Promise.resolve();
  });
  await expect(page.getByText(/เปิดหน้าต่างแยกไม่ได้/)).toHaveCount(0);
  const closed = await page.evaluate(async () => {
    const win = window as unknown as {
      enterPiP: (details: { reason: string }) => void;
      documentPictureInPicture: { requestWindow: () => Promise<Window> };
    };
    let closed = false;
    win.documentPictureInPicture.requestWindow = async () =>
      ({
        close() {
          closed = true;
        },
      }) as Window;
    win.enterPiP({ reason: "contentoccluded" });
    document.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();
    return closed;
  });
  expect(closed).toBe(true);
  expect(await original!.evaluate((el) => el.isConnected)).toBe(true);
  await expect(frame).toHaveAttribute("data-state", "playing");
  expect(counts.writes).toBe(1);
});

test("the same site player starts with sound and survives repeated tab returns without a second click", async ({
  page,
}) => {
  const { counts, open } = await playerWindowFixture(page, false, "allowed");
  await page.getByRole("button", { name: "เล่นทั้งห้อง", exact: true }).click();
  await expect(page.locator("iframe")).toHaveAttribute("data-state", "playing");
  const { view, player } = await open();
  await expect(player).toHaveAttribute("data-state", "playing");
  const area = await player.boundingBox();
  expect(area!.width).toBe(200);
  expect(area!.height).toBeGreaterThanOrEqual(200);
  expect(area!.height).toBeLessThanOrEqual(201);
  const initial = await player.elementHandle();
  for (let n = 0; n < 3; n++) {
    for (const state of ["hidden", "visible"]) {
      await page.evaluate((value) => {
        Object.defineProperty(document, "visibilityState", {
          value,
          configurable: true,
        });
        document.dispatchEvent(new Event("visibilitychange"));
      }, state);
      await expect(player).toHaveAttribute("data-state", "playing");
      await expect(player).toHaveAttribute("data-muted", "false");
      await expect(
        view.getByRole("button", { name: "เล่นพร้อมเสียง" }),
      ).toHaveCount(0);
    }
  }
  expect(await initial!.evaluate((el) => el.isConnected)).toBe(true);
  expect(page.context().pages()).toHaveLength(2);
  expect(counts.writes).toBe(1);
  expect(counts.joins).toBe(1);
  await page.getByRole("button", { name: "ย้ายวิดีโอกลับมาที่ห้อง" }).click();
  await expect.poll(() => view.isClosed()).toBe(true);
  await expect(page.locator("iframe")).toHaveAttribute("data-state", "playing");
});

test("disabling automatic windows keeps playback inline, survives reload and still allows a manual window", async ({
  page,
}) => {
  const { handlerReady, open, counts } = await playerWindowFixture(
    page,
    false,
    "allowed",
  );
  const play = page.getByRole("button", { name: "เล่นทั้งห้อง", exact: true });
  const disclosure = page.getByText("ข้อมูลและการใช้งาน", { exact: true });
  const automatic = page.getByRole("checkbox", {
    name: "เปิดหน้าต่างเล็กอัตโนมัติเมื่อพับจอหรือสลับแท็บ",
  });
  await play.click();
  await expect.poll(handlerReady).toBe(true);
  const inline = page.locator("iframe");
  const original = await inline.elementHandle();
  await disclosure.click();
  await automatic.uncheck();
  await expect.poll(handlerReady).toBe(false);
  await expect(inline).toHaveAttribute("data-state", "playing");
  expect(await original!.evaluate((el) => el.isConnected)).toBe(true);
  expect(counts.writes).toBe(1);
  await page.reload();
  await disclosure.click();
  await expect(automatic).not.toBeChecked();
  await disclosure.click();
  await expect(inline).toHaveAttribute("data-state", "playing");
  expect(await handlerReady()).toBe(false);
  const { player } = await open();
  await expect(player).toHaveAttribute("data-state", "playing");
  await expect(player).toHaveAttribute("data-muted", "false");
});

test("a covered player keeps playing and hands the approved next song back to the visible room", async ({
  page,
}) => {
  const { counts, open } = await playerWindowFixture(page, false, "allowed");
  const panel = page.getByRole("region", { name: "หน้า YouTube", exact: true });
  await panel
    .getByLabel("วางลิงก์ YouTube", { exact: true })
    .fill("https://youtu.be/lmnopqrstuv");
  await panel.getByRole("button", { name: "เข้าคิว", exact: true }).click();
  await expect(
    page
      .getByRole("region", { name: "คิววิดีโอของห้อง", exact: true })
      .locator("li"),
  ).toHaveCount(1);
  await page.getByRole("button", { name: "เล่นทั้งห้อง", exact: true }).click();
  await expect(page.locator("iframe")).toHaveAttribute("data-state", "playing");
  const { view, player } = await open();
  await expect(player).toHaveAttribute("data-state", "playing");
  for (const target of [page, view]) {
    await target.evaluate(() => {
      Object.defineProperty(document, "visibilityState", {
        value: "hidden",
        configurable: true,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
  }
  await expect(player).toHaveAttribute("data-state", "playing");
  await view.evaluate(() => {
    (
      window as unknown as { __youtubePlayers: { finish(): void }[] }
    ).__youtubePlayers[0]!.finish();
  });
  await expect(page).toHaveTitle(/^⏸ รอเล่น: เพลงถัดไป/);
  expect(counts.writes).toBe(1);
  await page.evaluate(() => {
    delete (document as unknown as Record<string, unknown>).visibilityState;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  const inline = page.locator("iframe");
  await expect(inline).toHaveAttribute("data-video-id", "lmnopqrstuv");
  await expect(inline).toHaveAttribute("data-state", "playing");
  await expect(inline).toHaveAttribute("data-muted", "false");
  await expect.poll(() => view.isClosed()).toBe(true);
  expect(counts.joins).toBe(1);
  expect(counts.writes).toBe(2);
});

test("a denied sound check in a popup preserves the audible room player until activation", async ({
  page,
}) => {
  const { counts } = await playerWindowFixture(page, false, "allowed-muted");
  const inline = page.locator("iframe");
  await page.getByRole("button", { name: "เล่นทั้งห้อง", exact: true }).click();
  await expect(inline).toHaveAttribute("data-state", "playing");
  const original = await inline.elementHandle();
  const popup = page.waitForEvent("popup");
  await page.getByRole("button", { name: "ฟังต่อเมื่อพับจอ" }).click();
  const view = await popup;
  const activate = view.getByRole("button", { name: /เล่นในหน้าต่างนี้/ });
  await expect(activate).toBeVisible();
  await expect(view.locator("iframe")).toHaveCount(0);
  expect(await original!.evaluate((el) => el.isConnected)).toBe(true);
  await expect(inline).toHaveAttribute("data-state", "playing");
  await expect(inline).toHaveAttribute("data-muted", "false");
  await activate.click();
  await expect(view.locator("main iframe")).toHaveAttribute(
    "data-state",
    "playing",
  );
  await expect(view.locator("main iframe")).toHaveAttribute(
    "data-muted",
    "false",
  );
  await expect(view.getByRole("button")).toHaveCount(0);
  await expect(inline).toHaveCount(0);
  expect(counts.writes).toBe(1);
});

test("a visible player window advances with sound after one click while the room tab is hidden, then clears the queue", async ({
  page,
}) => {
  const { open, room, counts } = await playerWindowFixture(page);
  const panel = page.getByRole("region", { name: "หน้า YouTube", exact: true });
  const queue = page.getByRole("region", { name: "คิววิดีโอของห้อง", exact: true });
  for (const [index, id] of ["lmnopqrstuv", "123456789ab"].entries()) {
    await panel
      .getByLabel("วางลิงก์ YouTube", { exact: true })
      .fill(`https://youtu.be/${id}`);
    await panel.getByRole("button", { name: "เข้าคิว", exact: true }).click();
    await expect(queue.locator("li")).toHaveCount(index + 1);
  }
  await queue.getByRole("button", { name: "เล่นถัดไป", exact: true }).click();
  await expect(page.locator("iframe")).toHaveAttribute("data-state", "playing");
  const { view, shell, player } = await open();
  await expect(shell.getByRole("status")).toContainText("แตะเพื่ออนุญาต");
  expect((await player.boundingBox())!.height).toBeGreaterThanOrEqual(200);
  await shell.getByRole("button", { name: "เล่นพร้อมเสียง" }).click();
  await expect(player).toHaveAttribute("data-state", "playing");
  await expect(player).toHaveAttribute("data-muted", "false");
  const first = await player.elementHandle();
  // A document too small to show the official player must pause locally,
  // and expanding it should restore playback without a shared pause.
  await view.setViewportSize({ width: 200, height: 199 });
  await expect(shell.getByText("ขยายหน้าต่างเพื่อดูต่อ")).toBeVisible();
  await expect(player).toHaveAttribute("data-state", "paused");
  expect(room.state.status).toBe("playing");
  await view.setViewportSize({ width: 200, height: 200 });
  await expect(player).toHaveAttribute("data-state", "playing");
  const finish = () =>
    player.evaluate((el) => {
      const win = el.ownerDocument.defaultView as unknown as {
        __youtubePlayers: { finish(): void }[];
      };
      win.__youtubePlayers[0]!.finish();
    });
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await finish();
  await expect(player).toHaveAttribute("data-video-id", "123456789ab");
  await expect(player).toHaveAttribute("data-load-start", "0");
  await expect(player).toHaveAttribute("data-state", "playing");
  await expect(player).toHaveAttribute("data-muted", "false");
  expect(await first!.evaluate((el) => el.isConnected)).toBe(true);
  expect(room.state.rev).toBe(2);
  expect(counts.joins).toBe(1);
  await finish();
  await expect.poll(() => room.state.source).toBeNull();
  await expect.poll(() => view.isClosed()).toBe(true);
  expect(counts.writes).toBe(3);
});

test("refusing the player window or losing its API keeps the playing room intact", async ({
  page,
}) => {
  const { room, counts } = await playerWindowFixture(page);
  await page.getByRole("button", { name: "เล่นทั้งห้อง", exact: true }).click();
  const frame = page.locator("iframe");
  await expect(frame).toHaveAttribute("data-state", "playing");
  const original = await frame.elementHandle();
  const button = page.getByRole("button", { name: "ฟังต่อเมื่อพับจอ" });
  await page.evaluate(() => {
    const original = window.open;
    window.open = () => {
      window.open = original;
      return null;
    };
    const api = (
      window as unknown as {
        documentPictureInPicture: { requestWindow: () => Promise<Window> };
      }
    ).documentPictureInPicture;
    const open = api.requestWindow;
    api.requestWindow = async () => {
      api.requestWindow = open;
      throw new DOMException("Denied", "NotAllowedError");
    };
  });
  await button.click();
  await expect(page.getByText(/เปิดหน้าต่างแยกไม่ได้/)).toBeVisible();
  await page
    .context()
    .route("https://www.youtube.com/iframe_api", (route) => route.abort());
  const popup = page.waitForEvent("popup");
  await button.click();
  const failed = await popup;
  await expect.poll(() => failed.isClosed()).toBe(true);
  await expect(button).toBeEnabled();
  await expect(frame).toHaveAttribute("data-state", "playing");
  expect(await original!.evaluate((el) => el.isConnected)).toBe(true);
  expect(room.state.status).toBe("playing");
  expect(counts.writes).toBe(1);
});

test("closing a guest's player window restores the main player and consent withdrawal closes both without room commands", async ({
  page,
}) => {
  const { open, counts } = await playerWindowFixture(page, true);
  const first = await open();
  await expect(first.player).toHaveAttribute("data-state", "cued");
  await first.view.close({ runBeforeUnload: true });
  await expect(page.locator("iframe")).toHaveAttribute("data-state", "cued");
  const second = await open();
  await page
    .getByRole("button", { name: "หยุดเชื่อมต่อ YouTube", exact: true })
    .click();
  await expect.poll(() => second.view.isClosed()).toBe(true);
  await expect(page.locator("iframe")).toHaveCount(0);
  expect(counts.writes).toBe(0);
  expect(counts.joins).toBe(1);
});

test("a hidden next-song cue shows local waiting without claiming playback or resetting the shared room", async ({
  page,
}) => {
  const { room } = await fixture(page);
  await page.getByText("ข้อมูลและการใช้งาน", { exact: true }).click();
  await page.getByText("ตรวจปัญหาเสียง", { exact: true }).click();
  await page.getByRole("button", { name: "เริ่มตรวจเสียง", exact: true }).click();
  const panel = page.getByRole("region", { name: "หน้า YouTube", exact: true });
  await panel
    .getByLabel("วางลิงก์ YouTube", { exact: true })
    .fill("https://youtu.be/lmnopqrstuv");
  await panel.getByRole("button", { name: "เข้าคิว", exact: true }).click();
  const queue = page.getByRole("region", { name: "คิววิดีโอของห้อง", exact: true });
  await expect(queue.locator("li")).toHaveCount(1);
  // Local test-only document visibility double; production never overrides it.
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await queue.getByRole("button", { name: "เล่นถัดไป", exact: true }).click();
  await expect.poll(() => room.state.source?.ref).toBe("lmnopqrstuv");
  await expect(page.locator("iframe")).toHaveAttribute("data-state", "cued");
  await expect(page).toHaveTitle(/^⏸ รอเล่น:/);
  await expect(
    page.getByRole("region", { name: "แถบควบคุมทั้งห้อง" }),
  ).toContainText("เครื่องนี้ยังไม่เล่น");
  const revision = room.state.rev;
  expect(room.state.status).toBe("playing");
  await page.evaluate(() => {
    delete (document as unknown as Record<string, unknown>).visibilityState;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page
    .getByRole("button", { name: "กลับไปที่ตัวเล่น YouTube", exact: true })
    .click();
  await expect(page.locator("iframe")).toHaveAttribute("data-state", "playing");
  expect(room.state.rev).toBe(revision);
  await expect(page).not.toHaveTitle(/^⏸ รอเล่น:/);
  await expect(
    page.getByRole("region", { name: "แถบควบคุมทั้งห้อง" }),
  ).not.toContainText("เครื่องนี้ยังไม่เล่น");
  await page
    .getByRole("button", { name: "หยุดและดูผลตรวจ", exact: true })
    .click();
  const report = await page
    .getByLabel("ผลตรวจเสียง", { exact: true })
    .inputValue();
  expect(report).toContain('"reason": "tab-hidden"');
  expect(report).toContain('"event": "provider-state"');
  expect(report).not.toContain("access_token");
  expect(report).not.toContain(room.id);
});

test("a pending visible provider preserves audio, sends no periodic play loop and supports local gesture recovery", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as unknown as { __holdProviderPlay: boolean }).__holdProviderPlay =
      true;
  });
  const { room } = await fixture(page);
  const frame = page.locator("iframe");
  await page.getByRole("button", { name: "เล่นทั้งห้อง", exact: true }).click();
  await expect(frame).toHaveAttribute("data-play-calls", "1");
  const revision = room.state.rev;
  // Observe several real one-second sync ticks and the former 2s retry window.
  await page.waitForTimeout(4500);
  await expect(frame).toHaveAttribute("data-play-calls", "1");
  await expect(frame).toHaveAttribute("data-volume", "80");
  await expect(
    page.getByRole("region", { name: "แถบควบคุมทั้งห้อง" }),
  ).toContainText("เครื่องนี้ยังไม่เล่น");
  await page.evaluate(() => {
    (window as unknown as { __holdProviderPlay: boolean }).__holdProviderPlay =
      false;
  });
  await page
    .getByRole("button", { name: "เริ่มเล่นในเครื่องนี้", exact: true })
    .click();
  await expect(frame).toHaveAttribute("data-state", "playing");
  await expect(frame).toHaveAttribute("data-volume", "80");
  expect(room.state.rev).toBe(revision);
});

async function fixture(
  page: Page,
  guest = false,
  configured = true,
  access?: Record<string, boolean>,
  solo = false,
) {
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
    state: playbackStateSchema.parse({
      source: { provider: "youtube", ref: "abcdefghijk" },
      status: "paused",
      position: 0,
      anchorAt: Date.now(),
      rev: 0,
      by: host,
    }),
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
  const queue = queueDouble({
    host,
    read: () => room.state,
    write: (state) => {
      counts.writes++;
      room.state = state;
      socket.invalidateState({ roomId, state });
    },
    publish: (queueRev) => socket.invalidateQueue({ roomId, queueRev }),
  });
  await page.route("**/api/screen/ice", (route) => {
    expect(route.request().headers()["authorization"]).toMatch(/^Bearer /);
    expect(route.request().postDataJSON()).toEqual({ roomId });
    return route.fulfill({
      json: {
        iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
        relayConfigured: false,
      },
    });
  });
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
    if (path.endsWith("/my_source_access") && access)
      return route.fulfill({ json: access });
    if (await queue(route, guest ? viewer : host)) return;
    if (path.endsWith("/join_room")) {
      counts.joins++;
      return route.fulfill({ json: room });
    }
    if (path.endsWith("/rooms")) return route.fulfill({ json: room });
    if (path.endsWith("/room_members"))
      return route.fulfill({
        json: (solo ? [host] : [host, viewer]).map((id) => ({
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
  return { counts, room, socket };
}

test("a chat outage reconnects only chat while the player, draft, search and room stay usable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 950 });
  const { socket, counts } = await fixture(page);
  const frame = page.locator("iframe");
  const input = page.getByLabel("ข้อความแชท", { exact: true });
  await input.fill("สวัสดี");
  await input.press("Enter");
  await expect(page.getByRole("log")).toContainText("สวัสดี");
  await expect(input).toBeFocused();
  await input.fill("ข้อความที่ยังไม่ได้ส่ง");
  await expect(frame).toHaveAttribute("data-state", "cued");
  const original = await frame.elementHandle();
  await page.evaluate(() => {
    const stage = document.querySelector('[data-testid="live-room-stage"]')!;
    const frame = stage.querySelector("iframe")!;
    const size = stage.getBoundingClientRect();
    new ResizeObserver(() => {
      if (Math.abs(stage.getBoundingClientRect().height - size.height) > 1)
        frame.dataset.resized = "true";
    }).observe(stage);
    new MutationObserver(() => {
      if (frame.dataset.state === "paused") frame.dataset.interrupted = "true";
    }).observe(frame, { attributeFilter: ["data-state"] });
  });
  await page.getByRole("button", { name: "เล่นทั้งห้อง", exact: true }).click();
  await expect(frame).toHaveAttribute("data-state", "playing");
  socket.failChatChannel();
  await expect(page.getByText("กำลังเชื่อมต่อแชท…", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "ส่งข้อความ", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "หยุดทั้งห้อง", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByLabel("ค้นหาใน YouTube", { exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "ส่งข้อความ", exact: true }),
  ).toBeEnabled();
  await expect(input).toHaveValue("ข้อความที่ยังไม่ได้ส่ง");
  await input.press("Enter");
  await expect(page.getByRole("log")).toContainText("ข้อความที่ยังไม่ได้ส่ง");
  expect(
    socket.joined.filter((topic) => topic.endsWith(":state")),
  ).toHaveLength(1);
  expect(socket.joined.filter((topic) => topic.endsWith(":chat"))).toHaveLength(
    2,
  );
  expect(counts.joins).toBe(1);
  expect(counts.writes).toBe(1);
  expect(await original!.evaluate((el) => el.isConnected)).toBe(true);
  await expect(frame).not.toHaveAttribute("data-interrupted", "true");
  await expect(frame).not.toHaveAttribute("data-resized", "true");
});

test("a visible window resumes a mid-song YouTube error at the last played second, without skipping or retrying in a loop", async ({
  page,
}) => {
  const { open, counts } = await playerWindowFixture(page);
  await page.getByRole("button", { name: "เล่นทั้งห้อง", exact: true }).click();
  await expect(page.locator("iframe")).toHaveAttribute("data-state", "playing");
  const { shell, player } = await open();
  await shell.getByRole("button", { name: "เล่นพร้อมเสียง" }).click();
  await expect(player).toHaveAttribute("data-state", "playing");
  const first = await player.elementHandle();
  const fail = () =>
    player.evaluate((el) => {
      const win = el.ownerDocument.defaultView as unknown as {
        __youtubePlayers: {
          state: number;
          position: number;
          options: { events: { onError(event: { data: number }): void } };
        }[];
      };
      const widget = win.__youtubePlayers[0]!;
      widget.state = -1;
      widget.position = 0;
      widget.options.events.onError({ data: 5 });
    });
  await expect
    .poll(async () => Number(await player.getAttribute("data-position")))
    .toBeGreaterThan(2);
  await fail();
  await expect(player).toHaveAttribute("data-state", "playing");
  expect(Number(await player.getAttribute("data-load-start"))).toBeGreaterThan(
    1,
  );
  await expect(player).toHaveAttribute("data-muted", "false");
  expect(await first!.evaluate((el) => el.isConnected)).toBe(true);
  await fail();
  await expect(shell.getByRole("status")).toContainText("โหลดไม่สำเร็จ");
  const timeline = page.getByLabel("กรอวิดีโอ", { exact: true });
  await expect(timeline).toBeDisabled();
  await expect(timeline).toHaveAttribute("max", "120");
  expect(Number(await timeline.inputValue())).toBeGreaterThan(1);
  await shell.getByRole("button", { name: "ลองเล่นต่อ" }).click();
  await expect(player).toHaveAttribute("data-state", "playing");
  expect(Number(await player.getAttribute("data-load-start"))).toBeGreaterThan(
    1,
  );
  expect(counts.writes).toBe(1);
  expect(counts.joins).toBe(1);
});

test("a failed embed cannot block a new queue revision or recover over it", async ({
  page,
}) => {
  const { counts, room } = await fixture(page, false, false, undefined, true);
  const panel = page.getByRole("region", { name: "หน้า YouTube", exact: true });
  await panel
    .getByLabel("วางลิงก์ YouTube", { exact: true })
    .fill("https://youtu.be/lmnopqrstuv");
  await panel.getByRole("button", { name: "เข้าคิว", exact: true }).click();
  const queue = page.getByRole("region", { name: "คิววิดีโอของห้อง", exact: true });
  await expect(queue.locator("li")).toHaveCount(1);
  await page.getByRole("button", { name: "เล่นทั้งห้อง", exact: true }).click();
  const frame = page.locator("iframe");
  await expect(frame).toHaveAttribute("data-state", "playing");
  await frame.evaluate((el) => {
    const win = el.ownerDocument.defaultView as unknown as {
      __youtubePlayers: {
        options: { events: { onError(event: { data: number }): void } };
      }[];
    };
    win.__youtubePlayers[0]!.options.events.onError({ data: 150 });
  });
  await expect(page.getByText(/เจ้าของวิดีโอไม่อนุญาตให้ฝัง/)).toBeVisible();
  await expect(frame).toHaveCount(0);
  expect(counts.writes).toBe(1);
  await queue.getByRole("button", { name: "เล่นถัดไป", exact: true }).click();
  await expect(frame).toHaveAttribute("data-video-id", "lmnopqrstuv");
  await expect(frame).toHaveAttribute("data-state", "playing");
  await expect(page.getByText(/เจ้าของวิดีโอไม่อนุญาตให้ฝัง/)).toHaveCount(0);
  expect(room.state.source?.ref).toBe("lmnopqrstuv");
  expect(counts.writes).toBe(2);
  expect(counts.joins).toBe(1);
});

test("a mid-song error without a visible player waits for return and resumes the solo position", async ({
  page,
}) => {
  const { counts } = await fixture(page, false, false, undefined, true);
  await page.getByRole("button", { name: "เล่นทั้งห้อง", exact: true }).click();
  const frame = page.locator("iframe");
  await expect(frame).toHaveAttribute("data-state", "playing");
  await expect
    .poll(async () => Number(await frame.getAttribute("data-position")))
    .toBeGreaterThan(2);
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));
    const widget = (
      window as unknown as {
        __youtubePlayers: {
          options: { events: { onError(event: { data: number }): void } };
        }[];
      }
    ).__youtubePlayers[0]!;
    widget.options.events.onError({ data: 5 });
  });
  await expect(frame).toHaveCount(0);
  await page.evaluate(() => {
    delete (document as unknown as Record<string, unknown>).visibilityState;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(frame).toHaveAttribute("data-state", "playing");
  expect(Number(await frame.getAttribute("data-load-start"))).toBeGreaterThan(
    2,
  );
  await expect(frame).toHaveAttribute("data-muted", "false");
  expect(counts.writes).toBe(1);
});

test("a solo host without a visible player keeps the next song queued until returning, but still clears the final song", async ({
  page,
}) => {
  const { room, counts } = await fixture(page, false, false, undefined, true);
  const panel = page.getByRole("region", { name: "หน้า YouTube", exact: true });
  await panel
    .getByLabel("วางลิงก์ YouTube", { exact: true })
    .fill("https://youtu.be/lmnopqrstuv");
  await panel.getByRole("button", { name: "เข้าคิว", exact: true }).click();
  const queue = page.getByRole("region", { name: "คิววิดีโอของห้อง", exact: true });
  await expect(queue.locator("li")).toHaveCount(1);
  await page.getByRole("button", { name: "เล่นทั้งห้อง", exact: true }).click();
  const frame = page.locator("iframe");
  await expect(frame).toHaveAttribute("data-state", "playing");
  const finishHidden = () =>
    page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: "hidden",
      });
      document.dispatchEvent(new Event("visibilitychange"));
      (
        window as unknown as { __youtubePlayers: { finish(): void }[] }
      ).__youtubePlayers
        .at(-1)!
        .finish();
    });
  await finishHidden();
  await expect(page).toHaveTitle(/^⏸ รอเล่น: เพลงถัดไป/);
  await expect(queue.locator("li")).toHaveCount(1);
  expect(counts.writes).toBe(1);
  await page.evaluate(() => {
    delete (document as unknown as Record<string, unknown>).visibilityState;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(frame).toHaveAttribute("data-video-id", "lmnopqrstuv");
  await expect(frame).toHaveAttribute("data-load-start", "0");
  await expect(frame).toHaveAttribute("data-state", "playing");
  await expect(frame).toHaveAttribute("data-muted", "false");
  expect(counts.writes).toBe(2);
  await finishHidden();
  await expect.poll(() => room.state.source).toBeNull();
  expect(counts.writes).toBe(3);
});

test("movie information menu searches, pages and shows details without replacing the room player or chat", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const { counts, room } = await fixture(page);
  const frame = await page.locator("iframe").elementHandle();
  await page.getByLabel("ข้อความแชท", { exact: true }).fill("movie draft");
  let movieRequests = 0;
  await page.route("**/api/omdb?**", (route) => {
    movieRequests++;
    expect(route.request().headers()["authorization"]).toMatch(/^Bearer /);
    const params = new URL(route.request().url()).searchParams;
    expect(params.get("roomId")).toBe(room.id);
    expect(params.has("apikey")).toBe(false);
    const item = {
      id: "tt0096895",
      title: "Batman",
      year: "1989",
      type: "movie",
      poster: null,
    };
    return route.fulfill({
      json: params.has("id")
        ? {
            ...item,
            rated: null,
            runtime: "126 min",
            genre: "Action",
            director: "Tim Burton",
            actors: "Michael Keaton",
            plot: "A city needs a hero.",
            language: "English",
            country: "USA",
            rating: "7.5",
            ratings: [{ source: "Internet Movie Database", value: "7.5/10" }],
          }
        : { items: [item], total: 11, page: Number(params.get("page")) },
    });
  });
  await page
    .getByRole("navigation", { name: "เลือกแหล่งวิดีโอ" })
    .getByRole("link", { name: "ข้อมูลหนัง", exact: true })
    .click();
  const movies = page.getByRole("region", { name: "ข้อมูลหนัง", exact: true });
  await expect(movies).toBeVisible();
  await expect(
    movies.getByRole("heading", { name: "Batman", exact: true }),
  ).toBeVisible();
  expect(movieRequests).toBe(1);
  await movies.getByLabel("ค้นหาชื่อหนังหรือซีรีส์", { exact: true }).fill("Batman");
  await movies
    .getByRole("button", { name: "ค้นหาข้อมูลหนัง", exact: true })
    .click();
  await expect(
    movies.getByRole("heading", { name: "Batman", exact: true }),
  ).toBeVisible();
  await expect(movies.getByLabel("ไม่มีโปสเตอร์", { exact: true })).toBeVisible();
  await movies.getByRole("button", { name: "ถัดไป", exact: true }).click();
  await expect(
    movies.getByText("พบ 11 เรื่อง · หน้า 2", { exact: true }),
  ).toBeVisible();
  await movies
    .getByRole("button", { name: "ดูรายละเอียด Batman", exact: true })
    .click();
  await expect(
    movies.getByText("A city needs a hero.", { exact: true }),
  ).toBeVisible();
  await expect(
    movies.getByRole("heading", { name: "Batman", exact: true }),
  ).toBeFocused();
  await expect(movies.getByRole("link", { name: /IMDb/ })).toHaveAttribute(
    "href",
    "https://www.imdb.com/title/tt0096895/",
  );
  expect(movieRequests).toBe(4);
  expect(
    await frame!.evaluate(
      (element) => element === document.querySelector("iframe"),
    ),
  ).toBe(true);
  await expect(page.getByLabel("ข้อความแชท", { exact: true })).toHaveValue(
    "movie draft",
  );
  expect(counts.joins).toBe(1);
  expect(counts.writes).toBe(0);
  for (const width of [320, 390, 768, 1440, 1920]) {
    await page.setViewportSize({ width, height: 1000 });
    await movies.scrollIntoViewIfNeeded();
    const bounds = await movies.boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(0);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width);
    expect(
      await movies.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`movie-detail-${width}.png`),
      fullPage: false,
    });
  }
  await movies.getByRole("button", { name: "กลับผลค้นหา", exact: true }).click();
  await expect(
    movies.getByText("พบ 11 เรื่อง · หน้า 2", { exact: true }),
  ).toBeVisible();
  await movies
    .getByRole("link", { name: "ค้นหา Trailer Batman", exact: true })
    .click();
  await expect(page).toHaveURL(/\/youtube\?q=Batman/);
  await expect(page.getByLabel("ค้นหาใน YouTube", { exact: true })).toHaveValue(
    "Batman 1989 official trailer",
  );
  await expect.poll(() => counts.searches).toBe(1);
  expect(
    await frame!.evaluate(
      (element) => element === document.querySelector("iframe"),
    ),
  ).toBe(true);
  expect(counts.writes).toBe(0);
});

test("initial movie examples show supplied posters and preset collections with usable trailer actions", async ({
  page,
}) => {
  const { counts } = await fixture(page, false, false);
  const queries: string[] = [];
  await page.route("https://m.media-amazon.com/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="180"><rect width="120" height="180" fill="#163f4b"/><text x="60" y="90" text-anchor="middle" fill="#a6f5dc" font-size="16">Movie</text></svg>',
    }),
  );
  await page.route("**/api/omdb?**", (route) => {
    const query = new URL(route.request().url()).searchParams.get("q")!;
    queries.push(query);
    return route.fulfill({
      json: {
        items: [
          {
            id: "tt0096895",
            title: query === "Interstellar" ? "Interstellar" : "Batman",
            year: "1989",
            type: "movie",
            poster: "https://m.media-amazon.com/images/M/test-poster.jpg",
          },
          {
            id: "tt0372784",
            title: "Batman Begins",
            year: "2005",
            type: "movie",
            poster: "https://m.media-amazon.com/images/M/test-poster-2.jpg",
          },
        ],
        total: 2,
        page: 1,
      },
    });
  });
  await page
    .getByRole("navigation", { name: "เลือกแหล่งวิดีโอ" })
    .getByRole("link", { name: "ข้อมูลหนัง", exact: true })
    .click();
  const movies = page.getByRole("region", { name: "ข้อมูลหนัง", exact: true });
  await expect(
    movies.getByRole("heading", { name: "Batman", exact: true }),
  ).toBeVisible();
  expect(queries).toEqual(["Batman"]);
  await expect(
    movies.getByRole("img", { name: "โปสเตอร์ Batman", exact: true }),
  ).toBeVisible();
  await expect(
    movies.getByRole("link", { name: "ค้นหา Trailer Batman", exact: true }),
  ).toHaveAttribute("href", /youtube\?q=Batman/);
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await movies.scrollIntoViewIfNeeded();
    expect(
      await movies.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    const fits = await movies.locator("li").evaluateAll((rows) =>
      rows.every((row) => {
        const bounds = row.getBoundingClientRect();
        return [...row.querySelectorAll("button,a")].every((action) => {
          const rect = action.getBoundingClientRect();
          return (
            rect.width > 0 &&
            rect.height >= 44 &&
            rect.left >= bounds.left &&
            rect.right <= bounds.right
          );
        });
      }),
    );
    expect(fits).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`movie-examples-${width}.png`),
      fullPage: false,
    });
  }
  await movies
    .getByRole("button", { name: "Interstellar", exact: true })
    .click();
  await expect(
    movies.getByRole("heading", { name: "Interstellar", exact: true }),
  ).toBeVisible();
  expect(queries).toEqual(["Batman", "Interstellar"]);
  expect(counts.writes).toBe(0);
});

test("movie menu shows setup errors and empty results without breaking the room", async ({
  page,
}) => {
  await fixture(page, true, false);
  let queries = 0;
  await page.route("**/api/omdb?**", (route) => {
    queries++;
    return route.fulfill(
      queries === 1
        ? {
            status: 503,
            json: { error: "ข้อมูลหนังยังไม่พร้อมให้บริการ กรุณาลองใหม่ภายหลัง" },
          }
        : { json: { items: [], total: 0, page: 1 } },
    );
  });
  await page
    .getByRole("navigation", { name: "เลือกแหล่งวิดีโอ" })
    .getByRole("link", { name: "ข้อมูลหนัง", exact: true })
    .click();
  const movies = page.getByRole("region", { name: "ข้อมูลหนัง", exact: true });
  await expect(movies.getByRole("alert")).toContainText(
    "ข้อมูลหนังยังไม่พร้อมให้บริการ",
  );
  await movies.getByLabel("ค้นหาชื่อหนังหรือซีรีส์", { exact: true }).fill("Unknown");
  await movies
    .getByRole("button", { name: "ค้นหาข้อมูลหนัง", exact: true })
    .click();
  await expect(
    movies.getByText("ไม่พบเรื่องที่ค้น ลองเปลี่ยนชื่อหนัง", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "เชื่อมต่อแล้ว" }),
  ).toBeVisible();
});

test("leaving the movie menu cancels stale requests without changing playback", async ({
  page,
}) => {
  const { counts, room } = await fixture(page, false, false);
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started = false;
  let requests = 0;
  await page.route("**/api/omdb?**", async (route) => {
    if (++requests === 1)
      return route.fulfill({ json: { items: [], total: 0, page: 1 } });
    started = true;
    await ready;
    await route
      .fulfill({ json: { items: [], total: 0, page: 1 } })
      .catch(() => {});
  });
  const nav = page.getByRole("navigation", { name: "เลือกแหล่งวิดีโอ" });
  await nav.getByRole("link", { name: "ข้อมูลหนัง", exact: true }).click();
  const movies = page.getByRole("region", { name: "ข้อมูลหนัง", exact: true });
  await expect(
    movies.getByText("ไม่พบเรื่องที่ค้น ลองเปลี่ยนชื่อหนัง", { exact: true }),
  ).toBeVisible();
  await movies.getByLabel("ค้นหาชื่อหนังหรือซีรีส์", { exact: true }).fill("Batman");
  await movies
    .getByRole("button", { name: "ค้นหาข้อมูลหนัง", exact: true })
    .click();
  await expect.poll(() => started).toBe(true);
  await nav.getByRole("link", { name: "YouTube", exact: true }).click();
  release();
  await expect(
    page.getByRole("region", { name: "หน้า YouTube", exact: true }),
  ).toBeVisible();
  await expect(movies).toHaveCount(0);
  expect(counts.writes).toBe(0);
  expect(room.state.source?.ref).toBe("abcdefghijk");
});

test("room search cards and navigation adapt to their panel width without clipped actions", async ({
  page,
}) => {
  await fixture(page);
  const source = page.getByRole("region", { name: "หน้า YouTube", exact: true });
  await expect(source.getByRole("heading").first()).toBeVisible();
  for (const width of [320, 390, 768, 1024, 1200, 1366, 1440, 1920]) {
    await page.setViewportSize({ width, height: 1000 });
    await source.scrollIntoViewIfNeeded();
    const geometry = await source.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const rows = [...element.querySelectorAll("li")].map((row) => {
        const bounds = row.getBoundingClientRect();
        const button = row.querySelector("button")!.getBoundingClientRect();
        const title = row.querySelector("h4")!.getBoundingClientRect();
        return {
          fits:
            button.left >= bounds.left &&
            button.right <= bounds.right &&
            title.left >= bounds.left &&
            title.right <= bounds.right,
          noOverlap: title.right <= button.left || title.bottom <= button.top,
          buttonHeight: button.height,
        };
      });
      return { left: rect.left, right: rect.right, rows };
    });
    expect(geometry.left).toBeGreaterThanOrEqual(0);
    expect(geometry.right).toBeLessThanOrEqual(width);
    expect(geometry.rows).toHaveLength(4);
    for (const row of geometry.rows) {
      expect(row.fits, `result at ${width}px`).toBe(true);
      expect(row.noOverlap).toBe(true);
      expect(row.buttonHeight).toBeGreaterThanOrEqual(44);
    }
    const nav = page.getByRole("navigation", { name: "เลือกแหล่งวิดีโอ" });
    const labelsFit = await nav.locator("a > span").evaluateAll((labels) =>
      labels.every((label) => {
        const style = getComputedStyle(label);
        return (
          style.whiteSpace === "nowrap" &&
          label.getBoundingClientRect().height < 30
        );
      }),
    );
    expect(labelsFit).toBe(true);
    await page.screenshot({
      path: test.info().outputPath(`search-cards-${width}.png`),
      fullPage: false,
    });
  }
  const leave = page.getByRole("button", { name: "ออกจากห้อง", exact: true });
  await page.setViewportSize({ width: 320, height: 568 });
  await leave.scrollIntoViewIfNeeded();
  const leaveBounds = await leave.boundingBox();
  const dockBounds = await page
    .getByRole("region", { name: "แถบควบคุมทั้งห้อง", exact: true })
    .boundingBox();
  expect(leaveBounds!.y).toBeGreaterThanOrEqual(0);
  expect(leaveBounds!.y + leaveBounds!.height).toBeLessThan(dockBounds!.y);
});

test("provider routes preserve the player/chat/membership; charts and queue admission need no checkboxes or preview", async ({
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
  await page.getByTestId("live-room-scroll").evaluate((element) => {
    element.scrollTop = 0;
  });
  const dockBox = await page
    .getByRole("region", { name: "แถบควบคุมทั้งห้อง", exact: true })
    .boundingBox();
  const scrollBox = await page.getByTestId("live-room-scroll").boundingBox();
  expect(scrollBox!.y + scrollBox!.height).toBeLessThanOrEqual(dockBox!.y);
  const viewportGeometry = await page.evaluate(() => ({
    fits: document.documentElement.scrollHeight <= innerHeight + 1,
    documentHeight: document.documentElement.scrollHeight,
    viewportHeight: innerHeight,
    bodyOverflow: getComputedStyle(document.body).overflow,
  }));
  expect(viewportGeometry, JSON.stringify(viewportGeometry)).toMatchObject({
    fits: true,
  });
  await page.screenshot({
    path: test.info().outputPath("youtube-dashboard.png"),
    fullPage: false,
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
  await panel.getByRole("button", { name: "+ เข้าคิว", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const queuePanel = page.getByRole("region", {
    name: "คิววิดีโอของห้อง",
    exact: true,
  });
  await expect(
    queuePanel.getByText("<script>unsafeTitle()</script>", { exact: true }),
  ).toBeVisible();
  expect(counts.writes).toBe(0); // Adding to a nonempty room never interrupts its player.
  await queuePanel
    .getByRole("button", { name: "เล่นถัดไป", exact: true })
    .click();
  await expect.poll(() => room.state.source?.ref).toBe("lmnopqrstuv");
  expect(counts.writes).toBe(1);
  await page.screenshot({
    path: test.info().outputPath("source-page-youtube.png"),
    fullPage: true,
  });
});

test("two consecutive requests for the same song each play once on the same iframe", async ({
  page,
}) => {
  const { counts, room } = await fixture(page, false, false, undefined, true);
  const panel = page.getByRole("region", { name: "หน้า YouTube", exact: true });
  await panel
    .getByLabel("วางลิงก์ YouTube", { exact: true })
    .fill("https://youtu.be/abcdefghijk");
  await panel.getByRole("button", { name: "เข้าคิว", exact: true }).click();
  await expect(
    page.getByRole("region", { name: "คิววิดีโอของห้อง" }).locator("li"),
  ).toHaveCount(1);
  await page.getByRole("button", { name: "เล่นทั้งห้อง", exact: true }).click();
  const frame = page.locator("iframe");
  await expect(frame).toHaveAttribute("data-state", "playing");
  const original = await frame.elementHandle();
  const finish = () =>
    page.evaluate(() => {
      (
        window as unknown as { __youtubePlayers: { finish(): void }[] }
      ).__youtubePlayers
        .at(-1)!
        .finish();
    });
  await finish();
  await expect(frame).toHaveAttribute("data-play-calls", "2");
  await expect(frame).toHaveAttribute("data-state", "playing");
  expect(await original!.evaluate((el) => el.isConnected)).toBe(true);
  expect(counts.writes).toBe(2);
  await finish();
  await expect.poll(() => room.state.source).toBeNull();
  expect(counts.writes).toBe(3);
});

test("FIFO queue advances once on real player end and empties the room after its last item", async ({
  page,
}) => {
  const { room, counts } = await fixture(page, false, false);
  const panel = page.getByRole("region", { name: "หน้า YouTube", exact: true });
  for (const id of ["lmnopqrstuv", "123456789ab"]) {
    await panel
      .getByLabel("วางลิงก์ YouTube", { exact: true })
      .fill(`https://youtu.be/${id}`);
    await panel.getByRole("button", { name: "เข้าคิว", exact: true }).click();
    await expect(
      panel.getByLabel("วางลิงก์ YouTube", { exact: true }),
    ).toHaveValue("");
  }
  const queue = page.getByRole("region", { name: "คิววิดีโอของห้อง", exact: true });
  await expect(queue.locator("li")).toHaveCount(2);
  expect(counts.writes).toBe(0);
  const retainedPlayer = await page.locator("iframe").elementHandle();
  await queue.getByRole("button", { name: "เล่นถัดไป", exact: true }).click();
  await expect.poll(() => room.state.source?.ref).toBe("lmnopqrstuv");
  await expect(page.locator("iframe")).toHaveAttribute("data-state", "playing");
  expect(await retainedPlayer!.evaluate((element) => element.isConnected)).toBe(
    true,
  );
  const finish = () =>
    page.evaluate(() => {
      const players = (
        window as unknown as { __youtubePlayers: { finish: () => void }[] }
      ).__youtubePlayers;
      players[players.length - 1]!.finish();
    });
  await finish();
  await expect.poll(() => room.state.source?.ref).toBe("123456789ab");
  await expect(page.locator("iframe")).toHaveAttribute("data-state", "playing");
  await expect(queue.locator("li")).toHaveCount(0);
  expect(counts.writes).toBe(2);
  await finish();
  await expect.poll(() => room.state.status).toBe("paused");
  expect(room.state.position).toBe(0);
  expect(room.state.source).toBeNull();
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(
    queue.getByRole("button", { name: "นำเพลงปัจจุบันออก" }),
  ).toHaveCount(0);
  const finalRev = room.state.rev;
  // Observe repeated sync/queue ticks: completion cannot replay or advance twice.
  await page.waitForTimeout(5500);
  expect(room.state.rev).toBe(finalRev);
  expect(counts.writes).toBe(3);
  await panel
    .getByLabel("วางลิงก์ YouTube", { exact: true })
    .fill("https://youtu.be/23456789abc");
  await panel.getByRole("button", { name: "เข้าคิว", exact: true }).click();
  await expect.poll(() => room.state.source?.ref).toBe("23456789abc");
  await expect(page.locator("iframe")).toHaveAttribute("data-state", "playing");
  expect(counts.writes).toBe(4); // Enqueue after completion starts once, never double-skips.
  await page.screenshot({
    path: test.info().outputPath("queue-player.png"),
    fullPage: true,
  });
});

test("natural YouTube completion survives the room clock reaching duration and retries a failed final transaction", async ({
  page,
}) => {
  await page.addInitScript(() => {
    (
      window as unknown as { __youtubeNaturalEndMs: number }
    ).__youtubeNaturalEndMs = 2800;
  });
  const { room, counts } = await fixture(page, false, false);
  let completions = 0;
  await page.route("**/rest/v1/rpc/advance_room_queue", async (route) => {
    if (route.request().postDataJSON().p_finished) {
      completions++;
      if (completions === 1)
        return route.fulfill({ status: 503, json: { code: "503" } });
    }
    return route.fallback();
  });
  const source = page.getByRole("region", { name: "หน้า YouTube", exact: true });
  await source
    .getByLabel("วางลิงก์ YouTube", { exact: true })
    .fill("https://youtu.be/lmnopqrstuv");
  await source.getByRole("button", { name: "เข้าคิว", exact: true }).click();
  const queue = page.getByRole("region", { name: "คิววิดีโอของห้อง", exact: true });
  await queue.getByRole("button", { name: "เล่นถัดไป", exact: true }).click();
  await expect(page.locator("iframe")).toHaveAttribute("data-state", "playing");
  // No finish() injection: the provider double only emits ENDED if it is allowed
  // to keep playing past the projected room end. A premature pause cancels it.
  await expect.poll(() => room.state.source, { timeout: 12000 }).toBeNull();
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(
    queue.getByRole("button", { name: "นำเพลงปัจจุบันออก" }),
  ).toHaveCount(0);
  expect(completions).toBe(2);
  expect(room.state.position).toBe(0);
  expect(room.state.status).toBe("paused");
  expect(counts.writes).toBe(2);
});

test("pause/start, transient snapshot read failure and reload keep one stable player without false socket reconnection", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const { counts } = await fixture(page, false, false);
  const frame = await page.locator("iframe").elementHandle();
  let failedRead = false;
  await page.route("**/rest/v1/rooms?**", async (route) => {
    if (!failedRead) {
      failedRead = true;
      return route.fulfill({ status: 503, json: { code: "503" } });
    }
    return route.fallback();
  });
  const statuses: string[] = [];
  await page.exposeFunction("recordConnection", (text: string) =>
    statuses.push(text),
  );
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const text =
        document.querySelector("header [role=status]")?.textContent ?? "";
      void (
        window as unknown as {
          recordConnection: (text: string) => Promise<void>;
        }
      ).recordConnection(text);
    });
    observer.observe(document.querySelector("header")!, {
      subtree: true,
      childList: true,
      characterData: true,
    });
  });
  for (let attempt = 0; attempt < 3; attempt++) {
    // Shared transport commands intentionally enforce a 500ms write limit.
    await page.waitForTimeout(550);
    await page.getByRole("button", { name: "เล่นทั้งห้อง", exact: true }).click();
    await expect(page.locator("iframe")).toHaveAttribute(
      "data-state",
      "playing",
    );
    await page.waitForTimeout(550);
    await page.getByRole("button", { name: "หยุดทั้งห้อง", exact: true }).click();
    await expect(page.locator("iframe")).toHaveAttribute(
      "data-state",
      "paused",
    );
  }
  expect(
    await frame!.evaluate(
      (element) => element === document.querySelector("iframe"),
    ),
  ).toBe(true);
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { __youtubePlayers: unknown[] }).__youtubePlayers
          .length,
    ),
  ).toBe(1);
  expect(statuses.every((status) => status.includes("เชื่อมต่อแล้ว"))).toBe(true);
  expect(counts.scripts).toBe(1);
  await page.reload();
  await expect(
    page.getByRole("status").filter({ hasText: "เชื่อมต่อแล้ว" }),
  ).toBeVisible();
  await expect(page.locator("iframe")).toHaveCount(1);
  await page.getByRole("button", { name: "เล่นทั้งห้อง", exact: true }).click();
  await expect(page.locator("iframe")).toHaveAttribute("data-state", "playing");
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { __youtubePlayers: unknown[] }).__youtubePlayers
          .length,
    ),
  ).toBe(1);
  await expect(
    page.getByText("การเชื่อมต่อขัดข้อง กำลังลองใหม่", { exact: true }),
  ).toHaveCount(0);
  const writesBeforeLocalReconnect = counts.writes;
  for (let attempt = 0; attempt < 2; attempt++) {
    await page
      .getByRole("button", { name: "หยุดเชื่อมต่อ YouTube", exact: true })
      .click();
    await expect(page.locator("iframe")).toHaveCount(0);
    await expect(
      page.getByRole("status").filter({ hasText: "เชื่อมต่อแล้ว" }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "เชื่อมต่อ YouTube อีกครั้ง", exact: true })
      .click();
    await expect(page.locator("iframe")).toHaveCount(1);
    await expect(page.locator("iframe")).toHaveAttribute(
      "data-state",
      "playing",
    );
    await expect(
      page.getByText("การเชื่อมต่อขัดข้อง กำลังลองใหม่", { exact: true }),
    ).toHaveCount(0);
  }
  expect(counts.writes).toBe(writesBeforeLocalReconnect);
  // Simulate a lifecycle notification only in the local browser test. Product
  // code must neither redefine document visibility nor pause because of it.
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      value: "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForTimeout(1100); // Include a regular sync tick after the event.
  await expect(page.locator("iframe")).toHaveAttribute("data-state", "playing");
  expect(await page.evaluate(() => document.visibilityState)).toBe("hidden");
  expect(counts.writes).toBe(writesBeforeLocalReconnect);
  await page.evaluate(() => {
    Reflect.deleteProperty(document, "visibilityState");
    document.dispatchEvent(new Event("visibilitychange"));
  });
});

test("missing queue SQL fails visibly without replacing playback or inventing a local queue", async ({
  page,
}) => {
  const { room, counts } = await fixture(page, false, false);
  await page.route("**/rest/v1/rpc/enqueue_room_youtube", (route) =>
    route.fulfill({
      status: 404,
      json: { code: "PGRST202", message: "private-internal-details" },
    }),
  );
  const panel = page.getByRole("region", { name: "หน้า YouTube", exact: true });
  await panel
    .getByLabel("วางลิงก์ YouTube", { exact: true })
    .fill("https://youtu.be/lmnopqrstuv");
  await panel.getByRole("button", { name: "เข้าคิว", exact: true }).click();
  await expect(
    page
      .getByRole("region", { name: "คิววิดีโอของห้อง", exact: true })
      .getByRole("alert"),
  ).toContainText("คิวยังไม่พร้อมใช้งาน");
  expect(room.state.rev).toBe(0);
  expect(counts.writes).toBe(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("typeahead coalesces keystrokes, waits for IME, restores charts on clear and cancels on navigation", async ({
  page,
}) => {
  const { counts } = await fixture(page);
  const panel = page.getByRole("region", { name: "หน้า YouTube", exact: true });
  const input = panel.getByLabel("ค้นหาใน YouTube", { exact: true });
  await expect(panel.getByText("3:43", { exact: true })).toBeVisible();
  await input.fill("a");
  await expect(panel.getByText("3:43", { exact: true })).toBeVisible();
  await page.waitForTimeout(650); // Beyond debounce: one character never spends quota.
  expect(counts.searches).toBe(0);
  await input.fill("");
  await input.pressSequentially("friends", { delay: 30 });
  await expect(
    panel.getByRole("heading", {
      name: "<script>unsafeTitle()</script>",
      exact: true,
    }),
  ).toBeVisible();
  expect(counts.searches).toBe(1);
  expect(counts.popular).toBe(1);
  await input.dispatchEvent("compositionstart");
  await input.fill("เพลงไทย");
  await page.waitForTimeout(650);
  expect(counts.searches).toBe(1);
  await input.dispatchEvent("compositionend");
  await expect.poll(() => counts.searches).toBe(2);
  await input.fill("");
  await expect(panel.getByText("3:43", { exact: true })).toBeVisible();
  expect(counts.popular).toBe(2);
  await input.fill("manual");
  await panel.getByRole("button", { name: "ค้นหา", exact: true }).click();
  await expect.poll(() => counts.searches).toBe(3);
  await page.waitForTimeout(650);
  expect(counts.searches).toBe(3); // Submit cancels the pending debounce.
  await input.fill("leave");
  await page
    .getByRole("navigation", { name: "เลือกแหล่งวิดีโอ", exact: true })
    .locator('a[href$="/links"]')
    .click();
  await page.waitForTimeout(650);
  expect(counts.searches).toBe(3);
});

test("late typeahead responses cannot replace the newest query results", async ({
  page,
}) => {
  await fixture(page);
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started = false;
  let delivered = false;
  await page.route("**/api/youtube/search?**", async (route) => {
    const q = new URL(route.request().url()).searchParams.get("q");
    if (!q) return route.fallback();
    if (q === "slow") {
      started = true;
      await held;
    }
    await route
      .fulfill({
        json: {
          items: [
            {
              videoId: "abcdefghijk",
              title: q === "slow" ? "Old result" : "Newest result",
              channel: "YouTube",
            },
          ],
        },
      })
      .catch(() => {});
    if (q === "slow") delivered = true;
  });
  const panel = page.getByRole("region", { name: "หน้า YouTube", exact: true });
  const input = panel.getByLabel("ค้นหาใน YouTube", { exact: true });
  await expect(input).toBeEnabled();
  await input.fill("slow");
  await expect.poll(() => started).toBe(true);
  await input.fill("newest");
  await expect(
    panel.getByRole("heading", { name: "Newest result", exact: true }),
  ).toBeVisible();
  release();
  await expect.poll(() => delivered).toBe(true);
  await expect(
    panel.getByRole("heading", { name: "Old result", exact: true }),
  ).toHaveCount(0);
  await expect(
    panel.getByRole("heading", { name: "Newest result", exact: true }),
  ).toBeVisible();
});

test("members can add attributed queue items while shared playback and non-YouTube sources stay host-only", async ({
  page,
}) => {
  const { counts } = await fixture(page, true, true);
  const panel = page.getByRole("region", { name: "หน้า YouTube", exact: true });
  await expect(
    panel.getByLabel("วางลิงก์ YouTube", { exact: true }),
  ).toBeEnabled();
  await expect(
    panel.getByRole("button", { name: "ค้นหา", exact: true }),
  ).toBeDisabled();
  await expect(
    panel.getByText("เกี่ยวกับข้อมูลและนโยบาย YouTube", { exact: true }),
  ).toBeVisible();
  await expect(panel.getByText("3:43", { exact: true })).toBeVisible();
  await panel
    .getByLabel("วางลิงก์ YouTube", { exact: true })
    .fill("https://youtu.be/lmnopqrstuv");
  await panel.getByRole("button", { name: "เข้าคิว", exact: true }).click();
  const queued = page.getByRole("region", {
    name: "คิววิดีโอของห้อง",
    exact: true,
  });
  await expect(
    queued.getByText("เพิ่มโดย source_guest · คุณ", { exact: true }),
  ).toBeVisible();
  await expect(
    queued.getByRole("button", {
      name: "ลบ lmnopqrstuv ออกจากคิว",
      exact: true,
    }),
  ).toBeEnabled();
  await expect(
    queued.getByRole("button", { name: "นำเพลงปัจจุบันออก", exact: true }),
  ).toBeDisabled();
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
  expect(counts.popular).toBe(1);
  expect(counts.joins).toBe(1);
});

test("host can queue a pasted YouTube link without a Data API key or a preview dialog", async ({
  page,
}) => {
  const { counts } = await fixture(page, false, false);
  const panel = page.getByRole("region", { name: "หน้า YouTube", exact: true });
  await panel
    .getByLabel("วางลิงก์ YouTube", { exact: true })
    .fill("https://youtu.be/abcdefghijk");
  await panel.getByRole("button", { name: "เข้าคิว", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page
      .getByRole("region", { name: "คิววิดีโอของห้อง", exact: true })
      .locator("li")
      .getByText("YouTube · abcdefghijk", { exact: true }),
  ).toBeVisible();
  expect(counts.scripts).toBe(1); // The canonical YouTube source connects automatically.
  expect(counts.searches).toBe(0);
  expect(counts.popular).toBe(0);
  expect(counts.writes).toBe(0);
});
