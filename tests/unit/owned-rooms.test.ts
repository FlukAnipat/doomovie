import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/supabase/browser", () => ({ getBrowserClient: vi.fn() }));
import { getBrowserClient } from "@/lib/supabase/browser";
import {
  ownedRoomRpc,
  ownedRoomsSchema,
  roomTitleSchema,
  ownedRoomError,
} from "@/lib/account/owned-rooms";
import { roomDisplayName } from "@/lib/room/contracts";

describe("owned room boundaries", () => {
  it("validates plain, bounded room titles and preserves unnamed rooms", () => {
    expect(roomTitleSchema.parse("  คืนนี้ฟังเพลง  ")).toBe("คืนนี้ฟังเพลง");
    for (const title of ["", " ", "a".repeat(61), "hello\nworld"])
      expect(roomTitleSchema.safeParse(title).success).toBe(false);
    expect(roomDisplayName({ code: "ABCDEFG2", title: "เพลงของเรา" })).toBe(
      "เพลงของเรา",
    );
    expect(roomDisplayName({ code: "ABCDEFG2" })).toBe("ห้อง ABCDEFG2");
  });
  it("does not accept client user IDs or unbounded pagination", async () => {
    await expect(
      ownedRoomRpc("my_owned_rooms", { p_page: 1, user_id: "another-user" }),
    ).rejects.toThrow();
    await expect(
      ownedRoomRpc("my_owned_rooms", { p_page: 0 }),
    ).rejects.toThrow();
    await expect(
      ownedRoomRpc("delete_owned_room", { p_room_id: "bad", p_revision: 0 }),
    ).rejects.toThrow();
    expect(getBrowserClient).not.toHaveBeenCalled();
  });
  it("sends checked metadata edits without writing canonical playback", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: true, error: null });
    vi.mocked(getBrowserClient).mockReturnValue({
      rpc,
    } as unknown as ReturnType<typeof getBrowserClient>);
    const input = {
      p_room_id: "00000000-0000-4000-8000-000000000001",
      p_revision: 2,
      p_title: "เพลงของเรา",
      p_host_only: true,
    };
    await expect(ownedRoomRpc("save_owned_room", input)).resolves.toBe(true);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("save_owned_room", input);
    await expect(
      ownedRoomRpc("save_owned_room", { ...input, state: {} }),
    ).rejects.toThrow();
  });
  it("bounds list responses and uses everyday error messages", () => {
    expect(ownedRoomsSchema.parse({ items: [], total: 0, page: 1 }).total).toBe(
      0,
    );
    expect(
      ownedRoomsSchema.safeParse({ items: [], total: -1, page: 1 }).success,
    ).toBe(false);
    expect(ownedRoomError("42501")).toContain("ห้องของตัวเอง");
    expect(ownedRoomError("40001")).toContain("โหลดรายการใหม่");
    expect(ownedRoomError("private database detail")).not.toMatch(
      /SQL|RPC|role|database/i,
    );
  });
});
