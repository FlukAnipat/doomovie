import { describe, expect, it, vi } from "vitest";
import { accountNext } from "@/lib/account/contracts";
import { getBrowserClient } from "@/lib/supabase/browser";
vi.mock("@/lib/supabase/browser", () => ({ getBrowserClient: vi.fn() }));
import {
  accountRoleSchema,
  displayNameSchema,
  profileSchema,
  settingsSchema,
  prepareAvatar,
  profileRpc,
} from "@/lib/account/profile";

describe("profile contracts", () => {
  it("supports only database admin/user roles and normalizes legacy members without promotion", () => {
    expect(accountRoleSchema.parse("admin")).toBe("admin");
    expect(accountRoleSchema.parse("user")).toBe("user");
    expect(accountRoleSchema.parse("member")).toBe("user");
    for (const role of [
      "owner",
      "superadmin",
      "Admin",
      "",
      null,
      { role: "admin" },
    ])
      expect(accountRoleSchema.safeParse(role).success).toBe(false);
  });
  it("reports absent admin privileges without granting or retrying writes", async () => {
    const rpc = vi.fn().mockResolvedValue({
      error: { code: "42501", message: "private provider detail" },
    });
    vi.mocked(getBrowserClient).mockReturnValue({
      rpc,
    } as unknown as ReturnType<typeof getBrowserClient>);
    await expect(profileRpc("admin_settings")).rejects.toMatchObject({
      code: "42501",
      message: "คุณไม่มีสิทธิ์เข้าหน้านี้ กรุณาติดต่อผู้ดูแล",
    });
    expect(rpc).toHaveBeenCalledExactlyOnceWith("admin_settings", undefined);
  });
  it("keeps a safe setup error distinct from role denial", async () => {
    const rpc = vi.fn().mockResolvedValue({
      error: { code: "PGRST202", message: "private server configuration" },
    });
    vi.mocked(getBrowserClient).mockReturnValue({
      rpc,
    } as unknown as ReturnType<typeof getBrowserClient>);
    await expect(profileRpc("admin_settings")).rejects.toMatchObject({
      code: "PGRST202",
      message: "บริการนี้ยังไม่พร้อม กรุณาลองใหม่ภายหลัง",
    });
  });
  it("allows only bounded plain display names", () => {
    expect(displayNameSchema.parse("  ฟังด้วยกัน  ")).toBe("ฟังด้วยกัน");
    for (const value of ["", " ", "x".repeat(41), "hello\nworld", "\u0000"]) {
      expect(displayNameSchema.safeParse(value).success).toBe(false);
    }
  });
  it("requires explicit verified roles and lock flags", () => {
    const profile = {
      username: "member",
      displayName: "Member",
      avatarPath: null,
      role: "member",
      avatarUpload: false,
      announcement: "",
    };
    expect(profileSchema.parse(profile).avatarUpload).toBe(false);
    expect(
      profileSchema.safeParse({ ...profile, role: "superadmin" }).success,
    ).toBe(false);
    expect(
      settingsSchema.safeParse({
        revision: -1,
        avatarUpload: true,
        announcement: "",
      }).success,
    ).toBe(false);
  });
  it("retains only the exact admin redirect", () => {
    expect(accountNext("/admin")).toBe("/admin");
    expect(accountNext("//attacker.test/admin")).toBe("/lobby");
    expect(accountNext("/admin?next=https://attacker.test")).toBe("/lobby");
  });
  it("rejects SVG and oversized inputs before image decoding", async () => {
    await expect(
      prepareAvatar(new File(["<svg/>"], "a.svg", { type: "image/svg+xml" })),
    ).rejects.toThrow("JPEG");
    await expect(
      prepareAvatar(
        new File([new Uint8Array(5 * 1024 * 1024 + 1)], "a.png", {
          type: "image/png",
        }),
      ),
    ).rejects.toThrow("5 MB");
  });
});
