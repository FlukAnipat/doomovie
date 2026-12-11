import { beforeEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  signInAnonymously: vi.fn(),
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ auth }) }));
vi.mock("@/lib/env", () => ({
  getPublicEnv: () => ({
    NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
  }),
}));
beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});
describe("anonymous session coordination", () => {
  it("reuses a stored session without creating another user", async () => {
    const session = { access_token: "test-token" };
    auth.getSession.mockResolvedValue({ data: { session }, error: null });
    const { ensureSession } = await import("@/lib/supabase/browser");
    expect(await ensureSession()).toBe(session);
    expect(auth.signInAnonymously).not.toHaveBeenCalled();
  });
  it("coalesces simultaneous sign-ins and retries after failure", async () => {
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    auth.signInAnonymously.mockResolvedValueOnce({
      data: { session: null },
      error: { message: "private backend details" },
    });
    const { ensureSession } = await import("@/lib/supabase/browser");
    const first = ensureSession();
    expect(ensureSession()).toBe(first);
    await expect(first).rejects.toThrow("เข้าสู่ระบบไม่สำเร็จ");
    auth.signInAnonymously.mockResolvedValueOnce({
      data: { session: { access_token: "test" } },
      error: null,
    });
    await expect(ensureSession()).resolves.toEqual({ access_token: "test" });
    expect(auth.signInAnonymously).toHaveBeenCalledTimes(2);
  });
});
