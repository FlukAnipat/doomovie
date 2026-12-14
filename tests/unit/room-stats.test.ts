import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/supabase/browser", () => ({ getBrowserClient: vi.fn() }));
import { getBrowserClient } from "@/lib/supabase/browser";
import {
  readRoomCreationCount,
  roomCreationCountSchema,
} from "@/lib/account/room-stats";

describe("own room creation statistics", () => {
  it("requires a safe nonnegative database count, never a default zero", () => {
    for (const value of [0, 1, 120])
      expect(roomCreationCountSchema.parse(value)).toBe(value);
    for (const value of [
      null,
      undefined,
      -1,
      0.5,
      "10",
      Number.MAX_SAFE_INTEGER + 1,
    ])
      expect(roomCreationCountSchema.safeParse(value).success).toBe(false);
  });
  it("reads only the session user's server RPC with no target ID", async () => {
    const rpc = vi.fn().mockResolvedValue({ data: 7, error: null });
    vi.mocked(getBrowserClient).mockReturnValue({
      rpc,
    } as unknown as ReturnType<typeof getBrowserClient>);
    await expect(readRoomCreationCount()).resolves.toBe(7);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("my_room_creation_count");
  });
  it("reports missing SQL without exposing upstream details or returning zero", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: null,
      error: { code: "PGRST202", message: "private upstream diagnostic" },
    });
    vi.mocked(getBrowserClient).mockReturnValue({
      rpc,
    } as unknown as ReturnType<typeof getBrowserClient>);
    await expect(readRoomCreationCount()).rejects.toThrow(
      "ยังดูสถิติไม่ได้ในขณะนี้ กรุณาลองใหม่ภายหลัง",
    );
  });
});
