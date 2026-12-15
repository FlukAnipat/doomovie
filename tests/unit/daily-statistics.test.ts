import { describe, expect, it } from "vitest";
import { dailyMusicSchema } from "@/lib/account/daily-music";
import { statisticsSchema, preferencesSchema } from "@/lib/account/statistics";
import { accountNext } from "@/lib/account/contracts";
describe("daily music and member statistics contracts", () => {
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
