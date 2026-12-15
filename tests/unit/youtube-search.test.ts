import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/youtube/search/route";
import { GET as config } from "@/app/api/youtube/config/route";
import { sourceMenu, sourceSection } from "@/lib/source/sections";
import {
  readableTitle,
  youtubeQuery,
  youtubeResults,
  youtubeThumbnail,
  youtubeDuration,
  youtubeViews,
  mergeYouTubeResults,
} from "@/lib/youtube/contracts";
import { parseYoutubeKey } from "@/lib/youtube/key";
const mocks = vi.hoisted(() => ({
  key: vi.fn(),
  getUser: vi.fn(),
  rpc: vi.fn(),
  client: vi.fn(),
  fetch: vi.fn(),
}));
vi.mock("@/lib/youtube/server", () => ({
  youtubeKey: mocks.key,
  youtubeRoomClient: mocks.client,
}));
const roomId = "00000000-0000-4000-8000-000000000003";
const googleBody = {
  items: [
    {
      id: { videoId: "abcdefghijk" },
      snippet: {
        title: "Music &amp; friends",
        channelTitle: "A &quot;channel&quot;",
      },
    },
  ],
};
function request(q = "เพลง", token: string | null = "room-session") {
  return new Request(
    `http://localhost/api/youtube/search?${new URLSearchParams({ roomId, q })}`,
    {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    },
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.key.mockReturnValue("private-google-key-for-test");
  mocks.getUser.mockResolvedValue({
    data: { user: { is_anonymous: false } },
    error: null,
  });
  mocks.rpc.mockResolvedValue({ data: "ok", error: null });
  mocks.client.mockReturnValue({
    auth: { getUser: mocks.getUser },
    rpc: mocks.rpc,
  });
  mocks.fetch.mockResolvedValue(Response.json(googleBody));
  vi.stubGlobal("fetch", mocks.fetch);
});
afterEach(() => vi.unstubAllGlobals());
describe("provider pages and safe result model", () => {
  it("formats only supplied provider duration and views, never invents statistics", () => {
    expect(youtubeDuration("PT3M43S")).toBe(223);
    expect(youtubeDuration("PT1H2M3S")).toBe(3723);
    expect(youtubeDuration("PT0S")).toBeNull();
    expect(youtubeDuration("unknown")).toBeNull();
    expect(youtubeViews()).toBeNull();
    expect(youtubeViews("2400000")).toBeTruthy();
  });
  it("accepts only Google API key format, never a Supabase key or a whitespace-wrapped key", () => {
    const key = "AIza" + "a".repeat(35);
    expect(parseYoutubeKey(key)).toBe(key);
    for (const value of [
      undefined,
      "",
      ` ${key}`,
      "sb_secret_not_a_google_key",
      "sb_publishable_test",
      "eyJhbGciOiJIUzI1NiJ9",
    ]) {
      expect(parseYoutubeKey(value)).toBeNull();
    }
  });
  it("defaults room entry to YouTube and matches provider path segments, never URL substrings", () => {
    expect(sourceSection("/room/ABCDEFG2")).toBe("youtube");
    expect(sourceSection("/room/ABCDEFG2/links")).toBe("links");
    expect(sourceSection("/room/youtube/uploads")).toBe("uploads");
    expect(sourceMenu("links")).toBe("url");
    expect(sourceMenu("netflix")).toBe("external");
  });
  it("validates bounded queries and constructs thumbnails only from validated video IDs", () => {
    expect(youtubeQuery.parse(" เพลง ")).toBe("เพลง");
    for (const value of ["a", "a".repeat(101), "hello\nworld"])
      expect(youtubeQuery.safeParse(value).success).toBe(false);
    expect(youtubeThumbnail("abcdefghijk")).toBe(
      "https://i.ytimg.com/vi/abcdefghijk/mqdefault.jpg",
    );
    expect(() => youtubeThumbnail("../secret")).toThrow();
    expect(readableTitle("&lt;script&gt;&amp;&#39;")).toBe("<script>&'");
    expect(
      youtubeResults.safeParse({
        items: [{ videoId: "bad-id", title: "x", channel: "y" }],
      }).success,
    ).toBe(false);
  });
});
describe("official YouTube Data API search boundary", () => {
  it("paginates 50 globally relevant results through the fixed official API with a fresh authorization gate", async () => {
    mocks.fetch.mockResolvedValueOnce(
      Response.json({ ...googleBody, nextPageToken: "CBUQAA" }),
    );
    const response = await GET(
      new Request(request("rock live").url + "&pageToken=CAUQAA", {
        headers: { Authorization: "Bearer room-session" },
      }),
    );
    expect(response.status).toBe(200);
    expect((await response.json()).nextPageToken).toBe("CBUQAA");
    const url = new URL(String(mocks.fetch.mock.calls[0]![0]));
    expect(url.searchParams.get("pageToken")).toBe("CAUQAA");
    expect(url.searchParams.get("q")).toBe("rock live");
    expect(url.searchParams.get("maxResults")).toBe("50");
    expect(url.searchParams.has("regionCode")).toBe(false);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });
  it("rejects duplicate, oversized and URL-like pagination tokens before provider access", async () => {
    for (const token of [
      "https://bad.test",
      "a".repeat(513),
      "CAUQAA&pageToken=CBUQAA",
    ]) {
      const suffix = token.includes("&") ? token : encodeURIComponent(token);
      expect(
        (
          await GET(
            new Request(request().url + `&pageToken=${suffix}`, {
              headers: { Authorization: "Bearer room-session" },
            }),
          )
        ).status,
      ).toBe(400);
    }
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it("preserves relevance order across overlapping pages without duplicate cards", () => {
    const first = { videoId: "abcdefghijk", title: "first", channel: "artist" };
    const second = { ...first, videoId: "lmnopqrstuv", title: "second" };
    expect(mergeYouTubeResults([first], [first, second])).toEqual([
      first,
      second,
    ]);
    expect(
      youtubeResults.safeParse({
        items: Array.from({ length: 50 }, () => first),
      }).success,
    ).toBe(true);
    expect(
      youtubeResults.safeParse({
        items: Array.from({ length: 51 }, () => first),
      }).success,
    ).toBe(false);
  });
  it("loads real Thai music charts using official videos.list and filters non-embeddable results", async () => {
    const video = {
      id: "abcdefghijk",
      snippet: { title: "Music &amp; friends", channelTitle: "Channel" },
      contentDetails: { duration: "PT3M43S" },
      statistics: { viewCount: "2400000" },
      status: { embeddable: true },
    };
    mocks.fetch.mockResolvedValueOnce(
      Response.json({
        items: [
          video,
          { ...video, id: "lmnopqrstuv", status: { embeddable: false } },
        ],
      }),
    );
    const req = new Request(
      `http://localhost/api/youtube/search?${new URLSearchParams({ roomId, mode: "popular" })}`,
      { headers: { Authorization: "Bearer room-session" } },
    );
    const response = await GET(req);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      items: [
        {
          videoId: "abcdefghijk",
          title: "Music & friends",
          channel: "Channel",
          duration: "PT3M43S",
          views: "2400000",
        },
      ],
    });
    const url = new URL(String(mocks.fetch.mock.calls[0]![0]));
    expect(url.origin).toBe("https://youtube.googleapis.com");
    expect(url.pathname).toBe("/youtube/v3/videos");
    expect(url.searchParams.get("chart")).toBe("mostPopular");
    expect(url.searchParams.get("regionCode")).toBe("TH");
    expect(url.searchParams.get("videoCategoryId")).toBe("10");
    expect(url.searchParams.has("q")).toBe(false);
    expect(mocks.rpc).toHaveBeenCalledWith("allow_youtube_room_search", {
      p_room_id: roomId,
    });
  });
  it("rejects unknown/duplicate discovery modes and mixed search/mostPopular parameters", async () => {
    for (const suffix of [
      "&mode=other",
      "&mode=popular",
      "&mode=popular&mode=popular",
    ]) {
      expect(
        (
          await GET(
            new Request(request().url + suffix, {
              headers: { Authorization: "Bearer room-session" },
            }),
          )
        ).status,
      ).toBe(400);
    }
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it("verifies identity and room control before cached provider access and returns only public fields", async () => {
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      items: [
        {
          videoId: "abcdefghijk",
          title: "Music & friends",
          channel: 'A "channel"',
        },
      ],
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mocks.getUser).toHaveBeenCalledWith("room-session");
    expect(mocks.rpc).toHaveBeenCalledWith("allow_youtube_room_search", {
      p_room_id: roomId,
    });
    const [input, options] = mocks.fetch.mock.calls[0]!;
    const url = new URL(String(input));
    expect(url.origin).toBe("https://youtube.googleapis.com");
    expect(url.pathname).toBe("/youtube/v3/search");
    expect(url.searchParams.get("type")).toBe("video");
    expect(url.searchParams.get("videoEmbeddable")).toBe("true");
    expect(url.searchParams.get("maxResults")).toBe("50");
    expect(url.searchParams.get("order")).toBe("relevance");
    expect(url.searchParams.has("regionCode")).toBe(false);
    expect(url.searchParams.has("relevanceLanguage")).toBe(false);
    expect(url.searchParams.has("key")).toBe(false);
    expect(url.href).not.toContain("private-google-key");
    expect(options.headers).toEqual({
      "X-Goog-Api-Key": "private-google-key-for-test",
    });
    expect(JSON.stringify(options)).not.toContain("room-session");
    expect(options.cache).toBe("force-cache");
    expect(options.next).toEqual({ revalidate: 3600 });
  });
  it("treats URL-like query text as search text, never an outbound destination", async () => {
    await GET(request("https://untrusted.example/watch"));
    expect(new URL(String(mocks.fetch.mock.calls[0]![0])).hostname).toBe(
      "youtube.googleapis.com",
    );
  });
  it("never exposes the key through configuration status", async () => {
    expect(await (await config()).json()).toEqual({ configured: true });
    mocks.key.mockReturnValue(null);
    expect(await (await config()).json()).toEqual({ configured: false });
  });
  it("rejects missing credentials before Supabase/provider access", async () => {
    expect((await GET(request("เพลง", null))).status).toBe(401);
    expect(mocks.client).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it.each([true, undefined])(
    "rejects anonymous/unverified user flags: %s",
    async (flag) => {
      mocks.getUser.mockResolvedValue({
        data: { user: { is_anonymous: flag } },
        error: null,
      });
      expect((await GET(request())).status).toBe(401);
      expect(mocks.rpc).not.toHaveBeenCalled();
      expect(mocks.fetch).not.toHaveBeenCalled();
    },
  );
  it("handles an absent API key without querying the optional search RPC", async () => {
    mocks.key.mockReturnValue(null);
    const response = await GET(request());
    expect(response.status).toBe(503);
    expect(await response.text()).toContain("การค้นหายังไม่พร้อม");
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it("does not contact YouTube when an administrator disables search", async () => {
    mocks.rpc.mockResolvedValue({ data: "disabled", error: null });
    const response = await GET(request());
    expect(response.status).toBe(503);
    expect(await response.text()).toContain("ปิดการค้นหาชั่วคราว");
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it.each([
    ["42501", 403],
    ["PGRST202", 503],
    ["network", 503],
  ])(
    "fails closed before provider access for gate error %s",
    async (code, status) => {
      mocks.rpc.mockResolvedValue({
        data: null,
        error: { code, message: "private-server-detail" },
      });
      const response = await GET(request());
      expect(response.status).toBe(status);
      expect(await response.text()).not.toContain("private-server-detail");
      expect(mocks.fetch).not.toHaveBeenCalled();
    },
  );
  it.each(["rate", "budget"])(
    "respects durable app limits: %s",
    async (reason) => {
      mocks.rpc.mockResolvedValue({ data: reason, error: null });
      const response = await GET(request());
      expect(response.status).toBe(429);
      expect(response.headers.has("retry-after")).toBe(true);
      expect(mocks.fetch).not.toHaveBeenCalled();
    },
  );
  it("rejects invalid and duplicated query parameters before authentication", async () => {
    expect((await GET(request("a"))).status).toBe(400);
    const duplicate = new Request(request().url + "&q=second", {
      headers: { Authorization: "Bearer test" },
    });
    expect((await GET(duplicate)).status).toBe(400);
    expect(mocks.client).not.toHaveBeenCalled();
  });
  it("maps provider quota failures without echoing arbitrary upstream errors", async () => {
    mocks.fetch.mockResolvedValue(
      Response.json(
        {
          error: {
            message: "private-google-key-for-test",
            errors: [{ reason: "quotaExceeded" }],
          },
        },
        { status: 403 },
      ),
    );
    const response = await GET(request());
    expect(response.status).toBe(503);
    const text = await response.text();
    expect(text).toContain("โควตา");
    expect(text).not.toContain("private-google-key");
  });
  it("does not treat a webpage response or malformed results as playable media", async () => {
    mocks.fetch.mockResolvedValueOnce(new Response("<html>not JSON</html>"));
    expect((await GET(request())).status).toBe(502);
    mocks.fetch.mockResolvedValueOnce(
      Response.json({
        items: [
          {
            id: { videoId: "../hidden" },
            snippet: { title: "x", channelTitle: "x" },
          },
        ],
      }),
    );
    expect((await GET(request())).status).toBe(502);
  });
});
