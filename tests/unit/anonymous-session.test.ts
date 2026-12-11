import { beforeEach, describe, expect, it, vi } from "vitest";
const auth = vi.hoisted(() => ({
  getSession: vi.fn(),
  getUser: vi.fn(),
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
  vi.resetAllMocks();
});
describe("registered session coordination", () => {
  it("reuses a stored session only after authoritative user verification", async () => {
    const session = { access_token: "test-token" };
    auth.getSession.mockResolvedValue({ data: { session }, error: null });
    auth.getUser.mockResolvedValue({
      data: { user: { is_anonymous: false } },
      error: null,
    });
    const { ensureSession } = await import("@/lib/supabase/browser");
    expect(await ensureSession()).toBe(session);
    expect(auth.getUser).toHaveBeenCalledOnce();
    expect(auth.signInAnonymously).not.toHaveBeenCalled();
  });
  it("coalesces attempts but never silently creates an anonymous replacement", async () => {
    auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    const { ensureSession } = await import("@/lib/supabase/browser");
    const first = ensureSession();
    expect(ensureSession()).toBe(first);
    await expect(first).rejects.toThrow("กรุณาเข้าสู่ระบบ");
    expect(auth.signInAnonymously).not.toHaveBeenCalled();
    auth.getSession.mockResolvedValue({
      data: { session: { access_token: "test" } },
      error: null,
    });
    auth.getUser.mockResolvedValue({
      data: { user: { is_anonymous: false } },
      error: null,
    });
    await expect(ensureSession()).resolves.toEqual({ access_token: "test" });
  });
  it.each([true, undefined])(
    "rejects an anonymous or unverified user flag: %s",
    async (flag) => {
      auth.getSession.mockResolvedValue({
        data: { session: { access_token: "test" } },
        error: null,
      });
      auth.getUser.mockResolvedValue({
        data: { user: { is_anonymous: flag } },
        error: null,
      });
      const { ensureSession } = await import("@/lib/supabase/browser");
      await expect(ensureSession()).rejects.toThrow("เข้าสู่ระบบ");
      expect(auth.signInAnonymously).not.toHaveBeenCalled();
    },
  );
});
