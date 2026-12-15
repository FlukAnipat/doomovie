import { describe, expect, it } from "vitest";
import { sourceAccessSchema } from "@/components/room/source-access";
describe("source access trust boundary", () => {
  it("requires actual booleans while missing optional services stay disabled independently", () => {
    const denied = {
      youtube: false,
      movies: false,
      netflix: false,
      links: false,
      uploads: false,
      screen: false,
    };
    expect(sourceAccessSchema.parse(denied)).toEqual(denied);
    expect(sourceAccessSchema.safeParse(null).success).toBe(false);
    expect(
      sourceAccessSchema.safeParse({ ...denied, youtube: "true" }).success,
    ).toBe(false);
    expect(sourceAccessSchema.parse({ youtube: true })).toEqual({
      ...denied,
      youtube: true,
    });
    expect(sourceAccessSchema.safeParse({}).success).toBe(false);
  });
});
