import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  queueSelection,
  queueRpc,
  queueResultSchema,
  queueSetupMessage,
} from "@/lib/room/queue";
const state = {
  source: { provider: "youtube", ref: "abcdefghijk" },
  status: "playing",
  position: 0,
  anchorAt: 1000,
  rev: 1,
  by: "00000000-0000-4000-8000-000000000001",
};
describe("direct YouTube queue admission", () => {
  it("classifies locally without probe/preview and retains normalized start time", () => {
    expect(
      queueSelection("https://youtu.be/abcdefghijk?t=1m30s", " Music "),
    ).toEqual({ videoId: "abcdefghijk", title: "Music", startAt: 90 });
    expect(
      queueSelection("https://youtube.com/shorts/abcdefghijk").startAt,
    ).toBe(0);
    expect(
      queueSelection("https://youtu.be/abcdefghijk", "a".repeat(200)).title,
    ).toHaveLength(120);
  });
  it.each([
    "http://youtube.com/watch?v=abcdefghijk",
    "https://evil.example/watch?v=abcdefghijk",
    "https://youtube.com.evil.example/watch?v=abcdefghijk",
    "https://127.0.0.1/movie.mp4",
    "javascript:alert(1)",
    "https://youtube.com/watch?v=bad",
  ])("rejects unsafe or unsupported links: %s", (url) => {
    expect(() => queueSelection(url)).toThrow();
  });
  it("validates authoritative playback and bounded queue items, never arbitrary provider JSON", () => {
    expect(
      queueResultSchema.safeParse({ applied: true, state, items: [] }).success,
    ).toBe(true);
    const item = { id: crypto.randomUUID(), source: state.source, startAt: 0 };
    expect(
      queueResultSchema.safeParse({
        applied: true,
        state,
        queueRev: 2,
        current: { id: item.id, addedBy: state.by, addedName: "member" },
        items: [{ ...item, addedBy: state.by, addedName: "member" }],
      }).success,
    ).toBe(true);
    expect(
      queueResultSchema.safeParse({
        applied: true,
        state,
        queueRev: -1,
        items: [],
      }).success,
    ).toBe(false);
    expect(
      queueResultSchema.safeParse({
        applied: true,
        state,
        items: [{ ...item, addedBy: "forged-user" }],
      }).success,
    ).toBe(false);
    expect(
      queueResultSchema.safeParse({ applied: true, state, items: [item] })
        .success,
    ).toBe(true);
    expect(
      queueResultSchema.safeParse({
        applied: true,
        state,
        items: Array(51).fill(item),
      }).success,
    ).toBe(false);
    expect(
      queueResultSchema.safeParse({
        applied: true,
        state,
        items: [
          {
            ...item,
            source: { provider: "youtube", ref: "https://evil.example" },
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      queueResultSchema.safeParse({
        applied: true,
        state,
        items: [
          {
            ...item,
            source: { provider: "html5", ref: "https://example.com/a.mp4" },
          },
        ],
      }).success,
    ).toBe(false);
    expect(
      queueResultSchema.safeParse({
        applied: true,
        state: { ...state, rev: -1 },
        items: [],
      }).success,
    ).toBe(false);
  });
  it("uses validated server responses and preserves CAS-conflict winners", async () => {
    const abortSignal = vi.fn().mockResolvedValue({
      data: { applied: false, state, items: [] },
      error: null,
    });
    const rpc = vi.fn().mockReturnValue({ abortSignal });
    const client = { rpc } as unknown as SupabaseClient;
    expect(
      (
        await queueRpc(
          client,
          "advance_room_queue",
          { p_room_id: "room", p_expected_rev: 0 },
          new AbortController().signal,
        )
      ).applied,
    ).toBe(false);
    expect(rpc).toHaveBeenCalledOnce();
    expect(abortSignal).toHaveBeenCalledOnce();
  });
  it.each([
    ["PGRST202", queueSetupMessage],
    ["42501", "คุณไม่มีสิทธิ์"],
    ["54000", "คิวเต็ม"],
    ["XX000", "อัปเดตคิวไม่สำเร็จ"],
  ])(
    "maps SQL error %s without leaking server details",
    async (code, message) => {
      const client = {
        rpc: () => ({
          abortSignal: async () => ({
            error: { code, message: "private-secret" },
          }),
        }),
      } as unknown as SupabaseClient;
      await expect(
        queueRpc(client, "room_queue", {}, new AbortController().signal),
      ).rejects.toThrow(message);
    },
  );
});
