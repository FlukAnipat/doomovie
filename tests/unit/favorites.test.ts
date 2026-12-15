import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/supabase/browser", () => ({ getBrowserClient: vi.fn() }));
import { getBrowserClient } from "@/lib/supabase/browser";
import { favoritesSchema, videoFavorites } from "@/lib/account/favorites";
describe("private video favorites", () => {
  it("allows more than ten saved results but rejects unknown providers and malformed IDs", () => {
    const item = { videoId: "abcdefghijk", title: "song", channel: "artist" };
    expect(
      favoritesSchema.safeParse({
        items: Array.from({ length: 200 }, () => item),
      }).success,
    ).toBe(true);
    expect(
      favoritesSchema.safeParse({
        items: [{ ...item, videoId: "https://evil.test" }],
      }).success,
    ).toBe(false);
  });
  it("does not accept forged identity or unvalidated input", async () => {
    await expect(
      videoFavorites({ videoId: "bad", title: "x", channel: "" }, true),
    ).rejects.toThrow("ข้อมูล");
    expect(getBrowserClient).not.toHaveBeenCalled();
  });
});
