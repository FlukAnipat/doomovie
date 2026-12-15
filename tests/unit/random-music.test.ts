import { describe, expect, it } from "vitest";
import { randomMusicBatch } from "@/hooks/use-room-random";
describe("random music batches", () => {
  it("selects at most three unique candidates without changing the original list", () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
    const copy = [...input];
    const batch = randomMusicBatch(input, () => 0.25);
    expect(batch).toHaveLength(3);
    expect(new Set(batch).size).toBe(3);
    expect(input).toEqual(copy);
    expect(randomMusicBatch([1, 2])).toHaveLength(2);
    expect(randomMusicBatch([])).toEqual([]);
  });
});
