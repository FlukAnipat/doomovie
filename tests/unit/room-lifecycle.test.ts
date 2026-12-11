import { afterEach, describe, expect, it, vi } from "vitest";
import { createClient, PostgrestError } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { createRoom } from "@/lib/room/create";
import {
  createRoomSchema,
  generateRoomCode,
  roomCodeSchema,
  roomError,
} from "@/lib/room/contracts";
import { readNickname, saveNickname } from "@/lib/room/nickname";
import { POST } from "@/app/api/rooms/route";

afterEach(() => vi.unstubAllGlobals());
describe("room lifecycle boundaries", () => {
  it("generates eight-character cryptographic codes in the supported alphabet", () => {
    const codes = Array.from({ length: 100 }, generateRoomCode);
    expect(
      codes.every(
        (code) => roomCodeSchema.safeParse(code).success && code.length === 8,
      ),
    ).toBe(true);
    expect(new Set(codes).size).toBe(100);
  });
  it("rejects extra fields and normalizes nicknames", () => {
    expect(createRoomSchema.parse({ nickname: " แพรว " })).toEqual({
      nickname: "แพรว",
    });
    expect(
      createRoomSchema.safeParse({ nickname: "a", host_id: "spoof" }).success,
    ).toBe(false);
  });
  it("keeps unavailable storage nonfatal and validates saved data", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error();
      },
      setItem: () => {
        throw new Error();
      },
    });
    expect(readNickname()).toBe("");
    expect(() => saveNickname("แพรว")).not.toThrow();
    vi.stubGlobal("localStorage", { getItem: () => " ".repeat(30) });
    expect(readNickname()).toBe("");
  });
  it("retries collisions only and bounds attempts", async () => {
    const client = createClient<Database>(
      "https://example.supabase.co",
      "sb_publishable_test",
      { auth: { persistSession: false } },
    );
    const rpc = vi.spyOn(client, "rpc");
    rpc.mockResolvedValue({
      success: false,
      data: null,
      error: new PostgrestError({
        code: "23505",
        message: "",
        details: "",
        hint: "",
      }),
      count: null,
      status: 409,
      statusText: "Conflict",
    });
    await createRoom(client, "แพรว");
    expect(rpc).toHaveBeenCalledTimes(5);
    rpc.mockClear();
    rpc.mockResolvedValue({
      success: false,
      data: null,
      error: new PostgrestError({
        code: "42501",
        message: "",
        details: "",
        hint: "",
      }),
      count: null,
      status: 403,
      statusText: "Forbidden",
    });
    await createRoom(client, "แพรว");
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it("maps errors without leaking backend details", () => {
    expect(roomError("P0001")).toContain("5 คน");
    expect(roomError("P0002")).toContain("ไม่พบห้อง");
    expect(roomError("secret backend detail")).not.toContain("secret");
  });
  it("rejects cross-origin and missing bearer before database access", async () => {
    const cross = await POST(
      new Request("http://localhost/api/rooms", {
        method: "POST",
        headers: { origin: "https://evil.test" },
      }),
    );
    expect(cross.status).toBe(403);
    const missing = await POST(
      new Request("http://localhost/api/rooms", {
        method: "POST",
        headers: { origin: "http://localhost" },
      }),
    );
    expect(missing.status).toBe(401);
    expect(missing.headers.get("cache-control")).toBe("no-store");
  });
});
