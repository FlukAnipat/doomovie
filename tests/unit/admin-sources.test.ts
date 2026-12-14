import { describe, expect, it } from "vitest";
import { sourceAccessSchema, sourceManagement } from "@/lib/admin/sources";
import { sourceSections } from "@/lib/source/sections";

describe("admin source menus", () => {
  it("covers every real room source menu and explains unsupported adapters", () => {
    expect(Object.keys(sourceManagement).sort()).toEqual(
      [...sourceSections].sort(),
    );
    expect(sourceManagement.netflix.supported).toContain("ยังไม่รองรับ");
    expect(sourceManagement.links.boundary).toContain("ไม่แกะลิงก์");
    expect(sourceManagement.uploads.supported).toContain("ยังไม่มี");
  });
  it("validates canonical source keys and server revision/availability", () => {
    expect(
      sourceAccessSchema.safeParse([
        { key: "links", locked: true, available: true, revision: 0 },
      ]).success,
    ).toBe(true);
    for (const key of ["proxy", "extractor", "Netflix"]) {
      expect(
        sourceAccessSchema.safeParse([
          { key, locked: false, available: true, revision: 0 },
        ]).success,
      ).toBe(false);
    }
    expect(
      sourceAccessSchema.safeParse([
        { key: "netflix", locked: false, available: false, revision: -1 },
      ]).success,
    ).toBe(false);
  });
});
