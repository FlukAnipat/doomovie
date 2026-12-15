import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/supabase/browser", () => ({ getBrowserClient: vi.fn() }));
import { getBrowserClient } from "@/lib/supabase/browser";
import {
  adminConsoleRpc,
  featureAccessSchema,
  accountListSchema,
  roomListSchema,
  overviewSchema,
  consoleSettingsSchema,
} from "@/lib/admin/console";

describe("admin console boundary", () => {
  it("validates manual feature policies without granting readiness or accepting unknown keys", () => {
    expect(
      featureAccessSchema.parse([
        { key: "shop", locked: false, available: false, revision: 1 },
      ])[0]?.available,
    ).toBe(false);
    expect(
      featureAccessSchema.safeParse([
        { key: "superadmin", locked: false, available: true, revision: 1 },
      ]).success,
    ).toBe(false);
  });
  it("supports legacy settings without pretending advanced switches are available", () => {
    expect(
      consoleSettingsSchema.parse({
        revision: 0,
        avatarUpload: true,
        announcement: "",
      }).youtubeSearch,
    ).toBeUndefined();
    expect(
      consoleSettingsSchema.parse({
        revision: 1,
        avatarUpload: true,
        announcement: "",
        youtubeSearch: false,
        movieSearch: true,
      }).youtubeSearch,
    ).toBe(false);
  });
  it("requires bounded actual overview counts and canonical account roles", () => {
    expect(
      overviewSchema.safeParse({
        accounts: -1,
        admins: 1,
        rooms: 0,
        online: 0,
        updatedAt: new Date().toISOString(),
      }).success,
    ).toBe(false);
    expect(
      accountListSchema.safeParse({
        items: [
          {
            id: "00000000-0000-4000-8000-000000000001",
            username: "admin",
            role: "owner",
            createdAt: new Date().toISOString(),
            rooms: 0,
          },
        ],
        total: 1,
        page: 1,
      }).success,
    ).toBe(false);
    expect(
      roomListSchema.safeParse({ items: [], total: 0, page: 1 }).success,
    ).toBe(true);
  });
  it("rejects injected role fields and invalid pagination before any request", async () => {
    await expect(
      adminConsoleRpc("admin_set_account_role", {
        p_user_id: "00000000-0000-4000-8000-000000000001",
        p_role: "admin",
        p_expected_role: "user",
        grant_all: true,
      }),
    ).rejects.toThrow("ตรวจข้อมูล");
    await expect(
      adminConsoleRpc("admin_accounts", { p_query: "", p_page: 0 }),
    ).rejects.toThrow("ตรวจข้อมูล");
    expect(getBrowserClient).not.toHaveBeenCalled();
  });
  it("sanitizes denied and stale backend errors", async () => {
    const abortSignal = vi
      .fn()
      .mockResolvedValueOnce({
        error: { code: "42501", message: "secret database detail" },
      })
      .mockResolvedValueOnce({
        error: { code: "40001", message: "private version detail" },
      });
    vi.mocked(getBrowserClient).mockReturnValue({
      rpc: vi.fn(() => ({ abortSignal })),
    } as unknown as ReturnType<typeof getBrowserClient>);
    await expect(adminConsoleRpc("admin_overview")).rejects.toThrow("ไม่มีสิทธิ์");
    await expect(adminConsoleRpc("admin_overview")).rejects.toThrow("โหลดใหม่");
    expect(abortSignal).toHaveBeenCalledWith(expect.any(AbortSignal));
  });
  it("distinguishes an obsolete screen whitelist from an incomplete backend without exposing SQL details", async () => {
    const abortSignal = vi
      .fn()
      .mockResolvedValueOnce({
        error: {
          code: "23514",
          message: "private.source_access_key_check failing row",
        },
      })
      .mockResolvedValueOnce({
        error: { code: "55000", message: "private backend detail" },
      });
    vi.mocked(getBrowserClient).mockReturnValue({
      rpc: vi.fn(() => ({ abortSignal })),
    } as unknown as ReturnType<typeof getBrowserClient>);
    await expect(adminConsoleRpc("restore_screen_policy")).rejects.toThrow(
      "โครงสร้างการตั้งค่าบริการยังเป็นรุ่นเก่า",
    );
    await expect(adminConsoleRpc("restore_screen_policy")).rejects.toThrow(
      "ยังติดตั้งไม่ครบ",
    );
  });
});
