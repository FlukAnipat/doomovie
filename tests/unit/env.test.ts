import { afterEach, describe, expect, it, vi } from "vitest";

import { getPublicEnv, parsePublicEnv } from "@/lib/env";

const validEnv = {
  NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test_only",
};

afterEach(() => vi.unstubAllEnvs());

describe("public environment", () => {
  it("accepts a project origin and a publishable key", () => {
    expect(parsePublicEnv(validEnv)).toEqual(validEnv);
  });

  it.each(["http://localhost:54321", "http://127.0.0.1:54321"])(
    "allows Supabase local at %s",
    (url) => {
      expect(
        parsePublicEnv({ ...validEnv, NEXT_PUBLIC_SUPABASE_URL: url })
          .NEXT_PUBLIC_SUPABASE_URL,
      ).toBe(url);
    },
  );

  it.each([
    "http://example.supabase.co",
    "javascript:alert(1)",
    "https://user:password@example.supabase.co",
    "https://example.supabase.co/path",
    "https://example.supabase.co?key=value",
    "https://example.supabase.co#fragment",
    "not-a-url",
    "",
  ])("rejects an unsafe or malformed origin: %s", (url) => {
    expect(() =>
      parsePublicEnv({ ...validEnv, NEXT_PUBLIC_SUPABASE_URL: url }),
    ).toThrow("NEXT_PUBLIC_SUPABASE_URL");
  });

  it.each([
    "sb_secret_do_not_leak",
    "eyJhbGciOiJIUzI1NiJ9",
    "",
    "sb_publishable_",
  ])("rejects invalid keys without echoing the value", (key) => {
    let message = "";
    try {
      parsePublicEnv({
        ...validEnv,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key,
      });
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      message = error.message;
    }
    expect(message).toContain("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
    if (key) expect(message).not.toContain(key);
  });

  it("fails clearly when required values are missing", () => {
    expect(() => parsePublicEnv({})).toThrow("คัดลอก .env.example");
    expect(() => parsePublicEnv({})).toThrow("NEXT_PUBLIC_SUPABASE_URL");
    expect(() => parsePublicEnv({})).toThrow(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    );
  });

  it("reads explicit public process variables", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", validEnv.NEXT_PUBLIC_SUPABASE_URL);
    vi.stubEnv(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      validEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    );
    expect(getPublicEnv()).toEqual(validEnv);
  });

  it("does not fall back to defaults when an environment value is absent", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", undefined);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", undefined);
    expect(() => getPublicEnv()).toThrow("บริการยังไม่พร้อม กรุณาลองใหม่ภายหลัง");
  });
});
