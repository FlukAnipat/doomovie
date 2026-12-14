import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/omdb/route";
import {
  movieQuery,
  safePoster,
  movieTrailerQuery,
} from "@/lib/omdb/contracts";
const mock = vi.hoisted(() => ({
  key: vi.fn(),
  client: vi.fn(),
  getUser: vi.fn(),
  rpc: vi.fn(),
  fetch: vi.fn(),
}));
vi.mock("@/lib/omdb/server", () => ({
  omdbKey: mock.key,
  omdbRoomClient: mock.client,
}));
const roomId = "00000000-0000-4000-8000-000000000003";
const card = {
  Title: "Batman",
  Year: "1989",
  imdbID: "tt0096895",
  Type: "movie",
  Poster: "N/A",
};
function request(
  extra: Record<string, string> = { q: "Batman" },
  token = true,
) {
  return new Request(
    `https://app.example/api/omdb?${new URLSearchParams({ roomId, ...extra })}`,
    {
      headers: token ? { Authorization: "Bearer private-session" } : {},
    },
  );
}
beforeEach(() => {
  vi.resetAllMocks();
  mock.key.mockReturnValue("private-test-key");
  mock.getUser.mockResolvedValue({
    data: { user: { is_anonymous: false } },
    error: null,
  });
  mock.rpc.mockResolvedValue({ data: "ok", error: null });
  mock.client.mockReturnValue({
    auth: { getUser: mock.getUser },
    rpc: mock.rpc,
  });
  mock.fetch.mockResolvedValue(
    Response.json({ Response: "True", Search: [card], totalResults: "11" }),
  );
  vi.stubGlobal("fetch", mock.fetch);
});
afterEach(() => vi.unstubAllGlobals());
describe("OMDb metadata-only server boundary", () => {
  it("builds a bounded trailer query from metadata without claiming any result is official", () => {
    expect(movieTrailerQuery({ title: "Batman", year: "1989" })).toBe(
      "Batman 1989 official trailer",
    );
    expect(
      movieTrailerQuery({ title: "A".repeat(500), year: null }).length,
    ).toBeLessThanOrEqual(100);
    expect(
      movieTrailerQuery({ title: "A\nmovie", year: "2024" }),
    ).not.toContain("\n");
  });
  it("searches a fixed HTTPS host with only the server key and normalizes N/A", async () => {
    const response = await GET(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      items: [
        {
          id: card.imdbID,
          title: "Batman",
          year: "1989",
          type: "movie",
          poster: null,
        },
      ],
      total: 11,
      page: 1,
    });
    const [url, options] = mock.fetch.mock.calls[0]!;
    expect(url.origin).toBe("https://www.omdbapi.com");
    expect(url.searchParams.get("s")).toBe("Batman");
    expect(url.searchParams.get("apikey")).toBe("private-test-key");
    expect(url.href).not.toContain("private-session");
    expect(options).toMatchObject({ cache: "no-store", redirect: "error" });
    expect(mock.rpc).toHaveBeenCalledWith("allow_omdb_room_search", {
      p_room_id: roomId,
    });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });
  it.each([
    { q: "x" },
    { q: "x\nxx" },
    { q: "Batman", page: "101" },
    { id: "tt1" },
    { id: "tt0096895", q: "Batman" },
    { q: "Batman", apikey: "injected" },
  ])("rejects malformed query before auth/upstream: %j", async (input) => {
    expect((await GET(request(input))).status).toBe(400);
    expect(mock.fetch).not.toHaveBeenCalled();
    expect(mock.client).not.toHaveBeenCalled();
  });
  it("rejects duplicate query parameters", async () => {
    const r = request();
    expect(
      (await GET(new Request(r.url + "&q=again", { headers: r.headers })))
        .status,
    ).toBe(400);
  });
  it("requires a registered authenticated member before consuming provider quota", async () => {
    expect((await GET(request(undefined, false))).status).toBe(401);
    mock.getUser.mockResolvedValueOnce({
      data: { user: { is_anonymous: true } },
    });
    expect((await GET(request())).status).toBe(401);
    mock.rpc.mockResolvedValueOnce({ error: { code: "42501" } });
    expect((await GET(request())).status).toBe(403);
    expect(mock.fetch).not.toHaveBeenCalled();
  });
  it.each(["rate", "budget"])("enforces durable %s limits", async (gate) => {
    mock.rpc.mockResolvedValue({ data: gate });
    expect((await GET(request())).status).toBe(429);
    expect(mock.fetch).not.toHaveBeenCalled();
  });
  it("reports missing config and migration without exposing credentials", async () => {
    mock.key.mockReturnValueOnce(null);
    const config = await GET(request());
    expect(config.status).toBe(503);
    expect(await config.text()).toContain("ข้อมูลหนังยังไม่พร้อมให้บริการ");
    mock.rpc.mockResolvedValue({ error: { code: "PGRST202" } });
    const migration = await GET(request());
    expect(migration.status).toBe(503);
    expect(await migration.text()).toContain("ข้อมูลหนังยังไม่พร้อมให้บริการ");
    expect(mock.fetch).not.toHaveBeenCalled();
  });
  it("does not contact OMDb when movie discovery is disabled", async () => {
    mock.rpc.mockResolvedValue({ data: "disabled", error: null });
    const response = await GET(request());
    expect(response.status).toBe(503);
    expect(await response.text()).toContain("ปิดข้อมูลหนังชั่วคราว");
    expect(mock.fetch).not.toHaveBeenCalled();
  });
  it("loads full detail by ID and allows absent rating sources and missing fields", async () => {
    mock.fetch.mockResolvedValue(
      Response.json({
        ...card,
        Response: "True",
        Rated: "N/A",
        Runtime: "126 min",
        Genre: "Action",
        Director: "Tim Burton",
        Actors: "Michael Keaton",
        Plot: "A story.",
        Language: "English",
        Country: "USA",
        imdbRating: "N/A",
      }),
    );
    const result = await GET(request({ id: card.imdbID }));
    expect(result.status).toBe(200);
    expect(await result.json()).toMatchObject({
      id: card.imdbID,
      rated: null,
      rating: null,
      ratings: [],
      plot: "A story.",
    });
    expect(mock.fetch.mock.calls[0]![0].searchParams.get("plot")).toBe("full");
  });
  it.each([
    ["Movie not found!", 200],
    ["Too many results.", 400],
    ["Request limit reached!", 429],
    ["Invalid API key!", 503],
    ["https://provider.example/?apikey=secret", 502],
  ])(
    "maps provider error %s without returning the raw message",
    async (error, status) => {
      mock.fetch.mockResolvedValue(
        Response.json({ Response: "False", Error: error }),
      );
      const response = await GET(request());
      expect(response.status).toBe(status);
      expect(await response.text()).not.toContain(error);
    },
  );
  it("sanitizes thrown URLs, invalid JSON and oversized bodies", async () => {
    for (const value of ["bad json", "x".repeat(256001)]) {
      mock.fetch.mockResolvedValueOnce(new Response(value));
      expect((await GET(request())).status).toBe(502);
    }
    mock.fetch.mockRejectedValue(
      new Error("https://www.omdbapi.com/?apikey=private-test-key"),
    );
    const result = await GET(request());
    expect(result.status).toBe(502);
    expect(await result.text()).not.toContain("private-test-key");
  });
  it("only permits approved HTTPS poster hosts; never accepts private/arbitrary URLs", () => {
    expect(
      safePoster("https://m.media-amazon.com/images/M/poster.jpg"),
    ).toBeTruthy();
    for (const value of [
      "N/A",
      "http://m.media-amazon.com/a",
      "https://127.0.0.1/a",
      "https://evil.example/a",
      "https://m.media-amazon.com.evil.example/a",
      "https://user:pass@m.media-amazon.com/a",
    ])
      expect(safePoster(value)).toBeNull();
    expect(movieQuery.safeParse("a".repeat(101)).success).toBe(false);
  });
});
