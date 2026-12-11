import { describe, expect, it } from "vitest";
import {
  chatSchema,
  demoMembers,
  demoViewSchema,
  nicknameSchema,
  previewHttpsUrl,
  readiness,
  roomCodeSchema,
} from "@/lib/demo/model";

describe("demo UI input", () => {
  it("normalizes room codes", () => {
    expect(roomCodeSchema.parse(" dmv7k2 ")).toBe("DMV7K2");
  });
  it.each(["", "SHORT", "ABCDEFGHI", "DOOM01", "<script>", "ABCD12"])(
    "rejects invalid code %s",
    (code) => {
      expect(roomCodeSchema.safeParse(code).success).toBe(false);
    },
  );
  it("trims a nickname and enforces limits", () => {
    expect(nicknameSchema.parse(" มิ้นต์ ")).toBe("มิ้นต์");
    expect(nicknameSchema.safeParse("  ").success).toBe(false);
    expect(nicknameSchema.safeParse("a".repeat(21)).success).toBe(false);
  });
  it("bounds chat text", () => {
    expect(chatSchema.parse(" hello ")).toBe("hello");
    expect(chatSchema.safeParse(" ").success).toBe(false);
    expect(chatSchema.safeParse("x".repeat(501)).success).toBe(false);
  });
  it("only accepts known preview states", () => {
    expect(demoViewSchema.safeParse("offline").success).toBe(true);
    expect(demoViewSchema.safeParse("<script>").success).toBe(false);
  });
});

describe("safe UI link previews (not production media validation)", () => {
  it("permits HTTPS and exact Netflix subdomains", () => {
    expect(previewHttpsUrl(" https://example.com/clip.mp4 ")).toBe(
      "https://example.com/clip.mp4",
    );
    expect(previewHttpsUrl("https://www.netflix.com/title/123", true)).toBe(
      "https://www.netflix.com/title/123",
    );
    expect(previewHttpsUrl("https://netflix.com", true)).toBe(
      "https://netflix.com/",
    );
  });
  it.each([
    "http://netflix.com",
    "javascript:alert(1)",
    "data:text/html,hi",
    "https://netflix.com.evil.test",
    "https://evilnetflix.com",
    "https://netflix.com@evil.test",
    "https://user:secret@netflix.com",
    "garbage",
  ])("rejects unsafe external ref %s", (ref) => {
    expect(previewHttpsUrl(ref, true)).toBeNull();
  });
});

describe("owner readiness summary", () => {
  it("includes unavailable people without dropping them", () => {
    expect(readiness(demoMembers)).toEqual({
      ready: 3,
      unavailable: 1,
      total: 4,
    });
  });
  it("supports an empty room", () => {
    expect(readiness([])).toEqual({ ready: 0, unavailable: 0, total: 0 });
  });
});
