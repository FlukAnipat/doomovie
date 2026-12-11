import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/rooms/route";

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), createRoom: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth: { getUser: mocks.getUser } }),
}));
vi.mock("@/lib/room/create", () => ({ createRoom: mocks.createRoom }));
vi.mock("@/lib/env", () => ({
  getPublicEnv: () => ({
    NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
  }),
}));
beforeEach(() => vi.resetAllMocks());
function request(body: string) {
  return new Request("http://localhost/api/rooms", {
    method: "POST",
    headers: {
      origin: "http://localhost",
      authorization: "Bearer test-token",
      "content-type": "application/json",
    },
    body,
  });
}
it("verifies the bearer user and creates with validated nickname only", async () => {
  mocks.getUser.mockResolvedValue({
    data: { user: { id: "self", is_anonymous: false } },
    error: null,
  });
  mocks.createRoom.mockResolvedValue({
    data: { code: "ABCDEFG2", host_id: "self" },
    error: null,
  });
  const result = await POST(request(JSON.stringify({ nickname: " แพรว " })));
  expect(result.status).toBe(201);
  expect(await result.json()).toEqual({ code: "ABCDEFG2" });
  expect(mocks.getUser).toHaveBeenCalledWith("test-token");
  expect(mocks.createRoom).toHaveBeenCalledWith(expect.anything(), "แพรว");
});
it("rejects invalid users without running room creation", async () => {
  mocks.getUser.mockResolvedValue({
    data: { user: null },
    error: { message: "secret" },
  });
  const result = await POST(request('{"nickname":"แพรว"}'));
  expect(result.status).toBe(401);
  expect(mocks.createRoom).not.toHaveBeenCalled();
  expect(await result.text()).not.toContain("secret");
});
it("rejects malformed, oversized and forged bodies before auth", async () => {
  for (const body of [
    "{",
    "x".repeat(1025),
    '{"nickname":"a","host_id":"forged"}',
  ]) {
    expect((await POST(request(body))).status).toBeGreaterThanOrEqual(400);
  }
  expect(mocks.getUser).not.toHaveBeenCalled();
});

it("accepts the browser LAN host when Next.js reconstructs a localhost URL", async () => {
  mocks.getUser.mockResolvedValue({
    data: { user: { id: "self", is_anonymous: false } },
    error: null,
  });
  mocks.createRoom.mockResolvedValue({
    data: { code: "ABCDEFG2" },
    error: null,
  });
  const req = request('{"nickname":"แพรว"}');
  req.headers.set("host", "192.168.137.1:3000");
  req.headers.set("origin", "http://192.168.137.1:3000");
  expect((await POST(req)).status).toBe(201);
});

it.each([
  "http://evil.test",
  "http://192.168.137.1:4000",
  "https://192.168.137.1:3000",
  "http://192.168.137.1:3000.evil.test",
  "null",
  "",
])("rejects mismatched LAN origins: %s", async (origin) => {
  const req = request('{"nickname":"แพรว"}');
  req.headers.set("host", "192.168.137.1:3000");
  req.headers.set("origin", origin);
  req.headers.set("x-forwarded-host", "evil.test");
  expect((await POST(req)).status).toBe(403);
  expect(mocks.getUser).not.toHaveBeenCalled();
});
it("does not let an anonymous identity create a new room", async () => {
  mocks.getUser.mockResolvedValue({
    data: { user: { id: "guest", is_anonymous: true } },
    error: null,
  });
  expect((await POST(request('{"nickname":"แพรว"}'))).status).toBe(401);
  expect(mocks.createRoom).not.toHaveBeenCalled();
});
