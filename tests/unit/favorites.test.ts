import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/supabase/browser", () => ({ getBrowserClient: vi.fn() }));
import { getBrowserClient } from "@/lib/supabase/browser";
import {
  favoritesSchema,
  videoFavorites,
  collectionNameSchema,
  renameFavoriteCollection,
} from "@/lib/account/favorites";
beforeEach(() => vi.resetAllMocks());
describe("private video favorites", () => {
  it("validates custom category names and handles older bookmark-only payloads", () => {
    expect(collectionNameSchema.parse(" Rock ")).toBe("Rock");
    expect(collectionNameSchema.safeParse("x".repeat(41)).success).toBe(false);
    expect(collectionNameSchema.safeParse("bad\u0000name").success).toBe(false);
    const old = favoritesSchema.parse({ items: [] });
    expect(old.collections).toEqual([]);
    expect(old.members).toEqual([]);
  });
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
  it("renames with validated names and stable ID, never a caller-supplied owner", async () => {
    const rpc = vi.fn(() => ({
      abortSignal: vi.fn().mockResolvedValue({
        data: { items: [], collections: [], members: [] },
        error: null,
      }),
    }));
    vi.mocked(getBrowserClient).mockReturnValue({
      rpc,
    } as unknown as ReturnType<typeof getBrowserClient>);
    const id = "b3300000-0000-4000-8000-000000000001";
    await renameFavoriteCollection(id, " เพลงร็อก ", "Rock");
    expect(rpc).toHaveBeenCalledWith("rename_favorite_collection", {
      p_collection_id: id,
      p_name: "เพลงร็อก",
      p_expected_name: "Rock",
    });
  });
  it("rejects bad rename IDs and blank names before calling the backend", async () => {
    await expect(
      renameFavoriteCollection("bad", "Rock", "Old"),
    ).rejects.toThrow();
    await expect(
      renameFavoriteCollection(
        "b3300000-0000-4000-8000-000000000001",
        " ",
        "Old",
      ),
    ).rejects.toThrow();
    expect(getBrowserClient).not.toHaveBeenCalled();
  });
  it.each([
    ["23505", "มีหมวดชื่อนี้แล้ว"],
    ["40001", "ชื่อหมวดถูกแก้ไขจากที่อื่นแล้ว"],
    ["PGRST202", "ยังติดตั้งไม่ครบ"],
  ])("reports safe rename errors for %s", async (code, message) => {
    const rpc = vi.fn(() => ({
      abortSignal: vi.fn().mockResolvedValue({
        data: null,
        error: { code, message: "private database details" },
      }),
    }));
    vi.mocked(getBrowserClient).mockReturnValue({
      rpc,
    } as unknown as ReturnType<typeof getBrowserClient>);
    await expect(
      renameFavoriteCollection(
        "b3300000-0000-4000-8000-000000000001",
        "New",
        "Old",
      ),
    ).rejects.toThrow(message);
  });
});
