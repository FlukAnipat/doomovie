import { beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/screen/ice/route";
const mocks = vi.hoisted(() => ({
  user: vi.fn(),
  rpc: vi.fn(),
  status: vi.fn(),
  config: vi.fn(),
  create: vi.fn(),
}));
vi.mock("@supabase/supabase-js", () => ({
  createClient: (...args: unknown[]) => {
    mocks.create(...args);
    return { auth: { getUser: mocks.user }, rpc: mocks.rpc };
  },
}));
vi.mock("@/lib/env", () => ({
  getPublicEnv: () => ({
    NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "public-test-key",
  }),
}));
vi.mock("@/lib/screen/turn", () => ({ screenTurnConfig: mocks.config }));
const roomId = "00000000-0000-4000-8000-000000000003";
function request() {
  return new Request("http://localhost/api/screen/ice", {
    method: "POST",
    headers: { origin: "http://localhost", authorization: "Bearer test-token" },
    body: JSON.stringify({ roomId }),
  });
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.user.mockResolvedValue({
    data: { user: { is_anonymous: false } },
    error: null,
  });
  mocks.rpc.mockReturnValue({ abortSignal: mocks.status });
  mocks.status.mockResolvedValue({
    data: { allowed: true, session: null, signals: [] },
    error: null,
  });
  mocks.config.mockReturnValue({
    iceServers: [{ urls: "stun:example.com" }],
    relayConfigured: false,
  });
});
it("issues no-store ICE only after room authorization using the caller JWT", async () => {
  const response = await POST(request());
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(mocks.rpc).toHaveBeenCalledWith("room_screen_status", {
    p_room_id: roomId,
    p_after: 0,
    p_live: false,
  });
  expect(mocks.create).toHaveBeenCalledWith(
    expect.anything(),
    "public-test-key",
    expect.objectContaining({
      global: { headers: { Authorization: "Bearer test-token" } },
    }),
  );
});
it("does not issue relay credentials to non-members or locked services", async () => {
  for (const result of [
    { error: { code: "42501" }, data: null },
    { error: null, data: { allowed: false, session: null, signals: [] } },
  ]) {
    mocks.status.mockResolvedValue(result);
    expect((await POST(request())).status).toBe(403);
  }
  expect(mocks.config).not.toHaveBeenCalled();
});
it("rejects anonymous users, expired sessions and foreign origins before issuing credentials", async () => {
  const foreign = request();
  foreign.headers.set("origin", "https://evil.example");
  expect((await POST(foreign)).status).toBe(403);
  for (const user of [null, { is_anonymous: true }]) {
    mocks.user.mockResolvedValue({ data: { user }, error: null });
    expect((await POST(request())).status).toBe(401);
  }
  expect(mocks.rpc).not.toHaveBeenCalled();
  expect(mocks.config).not.toHaveBeenCalled();
});
it("never returns configuration secrets from setup errors", async () => {
  mocks.config.mockImplementation(() => {
    throw new Error("private-secret-value");
  });
  const response = await POST(request());
  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain("private-secret-value");
});
