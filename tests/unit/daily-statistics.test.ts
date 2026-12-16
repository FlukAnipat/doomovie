import { describe, expect, it } from "vitest";
import { dailyMusicSchema } from "@/lib/account/daily-music";
import {
  statisticsSchema,
  preferencesSchema,
  parseMemberStatistics,
  usageTime,
  statisticsPresentationSchema,
  levelProgress,
} from "@/lib/account/statistics";
import { accountNext } from "@/lib/account/contracts";
describe("daily music and member statistics contracts", () => {
  it("shows per-level progress and larger thresholds without guessing legacy XP", () => {
    const base = { avatarPath: null, color: null, frame: null, effect: null };
    expect(levelProgress({ ...base, level: 1 })).toBeNull();
    expect(
      levelProgress({
        ...base,
        level: 1,
        progress: { xp: 20, levelStartXp: 0, nextLevelXp: 100 },
      }),
    ).toMatchObject({ earned: 20, required: 100, remaining: 80, percent: 20 });
    expect(
      levelProgress({
        ...base,
        level: 2,
        progress: { xp: 120, levelStartXp: 100, nextLevelXp: 250 },
      }),
    ).toMatchObject({ earned: 20, required: 150, remaining: 130 });
    expect(
      levelProgress({
        ...base,
        level: 100,
        progress: { xp: 999999, levelStartXp: 252450, nextLevelXp: null },
      })?.max,
    ).toBe(true);
    expect(
      levelProgress({
        ...base,
        level: 2,
        progress: { xp: 20, levelStartXp: 100, nextLevelXp: 250 },
      }),
    ).toBeNull();
  });
  it("accepts canonical avatar paths and only known cosmetic styles", () => {
    const path = "b3500000-0000-4000-8000-000000000001/avatar.webp";
    const value = statisticsPresentationSchema.parse({
      avatarPath: path,
      color: "mint",
      frame: "gold",
      effect: "glow",
      level: 5,
    });
    expect(value).toEqual({
      avatarPath: path,
      color: "mint",
      frame: "gold",
      effect: "glow",
      level: 5,
    });
    const unsafe = statisticsPresentationSchema.parse({
      avatarPath: "https://evil.test/image.jpg",
      color: "arbitrary-class",
      frame: "admin",
      effect: "<style>",
      level: 999,
    });
    expect(unsafe).toEqual({
      avatarPath: null,
      color: null,
      frame: null,
      effect: null,
      level: 1,
    });
  });
  it("accepts legacy pages without preferences but does not invent editable fields", () => {
    const data = parseMemberStatistics({ total: 0, items: [] });
    expect(data.preferences).toBeUndefined();
  });
  it("never displays raw validation paths or Zod internals for broken payloads", () => {
    expect(() => parseMemberStatistics({ items: "broken" })).toThrow(
      "รูปแบบข้อมูลสถิติไม่ตรงกับระบบ",
    );
    try {
      parseMemberStatistics({});
    } catch (error) {
      expect((error as Error).message).not.toMatch(
        /invalid_type|expected|path|Zod/,
      );
    }
  });
  it("shows minutes rather than misleading zero-hour totals", () => {
    expect(usageTime(0)).toBe("0 นาที");
    expect(usageTime(30)).toBe("ไม่ถึง 1 นาที");
    expect(usageTime(1800)).toBe("30 นาที");
    expect(usageTime(7200)).toBe("2 ชม.");
    expect(usageTime(7260)).toBe("2 ชม. 1 นาที");
  });
  it("validates top completed songs without accepting arbitrary external URLs", () => {
    const item = {
      displayName: "สมาชิก",
      self: false,
      seconds: 1,
      songs: 2,
      genre: "",
      artist: "",
      topSong: { videoId: "abcdefghijk", title: "เพลง", days: 2 },
    };
    expect(
      parseMemberStatistics({ total: 1, items: [item] }).items[0]?.topSong
        ?.days,
    ).toBe(2);
    expect(
      statisticsSchema.safeParse({
        total: 1,
        items: [
          {
            ...item,
            topSong: { ...item.topSong, videoId: "https://evil.test" },
          },
        ],
      }).success,
    ).toBe(false);
  });
  it("accepts only the bounded daily draw and nonnegative counters", () => {
    const data = {
      day: "2026-12-15",
      listened: 2,
      enqueued: 3,
      listenTarget: 3,
      enqueueTarget: 4,
    };
    expect(dailyMusicSchema.safeParse(data).success).toBe(true);
    for (const patch of [
      { listened: -1 },
      { enqueueTarget: 6 },
      { listenTarget: 1 },
      { enqueued: 0.5 },
    ])
      expect(dailyMusicSchema.safeParse({ ...data, ...patch }).success).toBe(
        false,
      );
  });
  it("validates aggregate pages and strips private or fabricated fields", () => {
    const row = {
      displayName: "Fluk",
      self: true,
      seconds: 3600,
      songs: 3,
      genre: "",
      artist: "",
    };
    const data = {
      total: 1,
      preferences: { genre: "", artist: "" },
      items: [{ ...row, email: "private@example.test" }],
    };
    expect(statisticsSchema.parse(data).items[0]).toEqual(row);
    expect(
      statisticsSchema.safeParse({ ...data, items: [{ ...row, seconds: -1 }] })
        .success,
    ).toBe(false);
    expect(
      statisticsSchema.safeParse({
        ...data,
        items: Array.from({ length: 26 }, () => row),
      }).success,
    ).toBe(false);
  });
  it("accepts explicit editable preferences, not a forged owner or control characters", () => {
    expect(
      preferencesSchema.parse({ p_genre: " ป๊อป ", p_artist: " Artist " }),
    ).toEqual({ p_genre: "ป๊อป", p_artist: "Artist" });
    expect(
      preferencesSchema.safeParse({
        p_genre: "",
        p_artist: "",
        user_id: "someone",
      }).success,
    ).toBe(false);
    expect(
      preferencesSchema.safeParse({ p_genre: "x\n", p_artist: "a\u0000b" })
        .success,
    ).toBe(false);
    expect(accountNext("/statistics")).toBe("/statistics");
    expect(accountNext("https://other.test/statistics")).toBe("/lobby");
  });
});
