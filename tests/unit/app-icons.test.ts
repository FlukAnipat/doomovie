import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";

describe("installed app icons", () => {
  it("ships each PNG referenced in the manifest at its declared size", () => {
    for (const icon of manifest().icons ?? []) {
      const image = readFileSync(`public${icon.src}`);
      expect(image.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
      expect(`${image.readUInt32BE(16)}x${image.readUInt32BE(20)}`).toBe(
        icon.sizes,
      );
    }
  });
  it("ships an Apple touch icon and ICO favicon instead of broken references", () => {
    const apple = readFileSync("src/app/apple-icon.png");
    expect(apple.readUInt32BE(16)).toBe(180);
    const favicon = readFileSync("src/app/favicon.ico");
    expect(favicon.readUInt16LE(2)).toBe(1);
    expect(favicon.readUInt16LE(4)).toBe(3);
  });
});
