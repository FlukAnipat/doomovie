import { describe, expect, it } from "vitest";

import { cn } from "@/lib/utils";

describe("cn", () => {
  it("combines conditional classes", () => {
    expect(cn("flex", false, { hidden: false, "items-center": true })).toBe(
      "flex items-center",
    );
  });

  it("lets callers override conflicting Tailwind utilities", () => {
    expect(cn("px-4", "px-6")).toBe("px-6");
  });
});
