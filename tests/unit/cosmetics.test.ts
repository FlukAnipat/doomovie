import { expect, it } from "vitest";
import { cosmeticStyleSchema } from "@/lib/account/cosmetics";
import { cosmeticClass } from "@/components/account/cosmetic-style";
it("uses a bounded shared cosmetic style allowlist in every display context", () => {
  for (const style of cosmeticStyleSchema.options) {
    expect(cosmeticClass("frame", style)).not.toContain("undefined");
    expect(cosmeticClass("effect", style)).not.toContain("undefined");
    expect(cosmeticClass("color", style)).not.toContain("undefined");
  }
  expect(cosmeticStyleSchema.safeParse("external-url-or-css").success).toBe(
    false,
  );
  expect(cosmeticClass("frame", null)).toBe("");
});
