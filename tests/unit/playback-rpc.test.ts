import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import type { Database } from "@/lib/supabase/database.types";
import {
  commitPlayback,
  commitSource,
  fetchServerTime,
} from "@/lib/room/playback-rpc";

const roomId = "00000000-0000-4000-8000-000000000001";
const canonical = {
  source: { provider: "html5", ref: "https://example.test/film.mp4" },
  status: "paused",
  position: 12,
  anchorAt: 1_000_000,
  rev: 2,
  by: roomId,
};
const command = {
  roomId,
  expectedRev: 1,
  status: "playing" as const,
  position: 10,
};
function setup(body: unknown, status = 200) {
  const fetch = vi.fn(async () => Response.json(body, { status }));
  const client = createClient<Database>(
    "https://example.supabase.co",
    "sb_publishable_test",
    {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch },
    },
  );
  return { client, fetch };
}
describe("authoritative playback RPC boundary", () => {
  it("commits a source through checked CAS RPC and does not retry conflicts", async () => {
    const h = setup({ applied: false, state: canonical });
    const result = await commitSource(
      h.client,
      roomId,
      1,
      canonical.source,
      new AbortController().signal,
    );
    expect(result.applied).toBe(false);
    expect(h.fetch).toHaveBeenCalledOnce();
    await expect(
      commitSource(
        h.client,
        roomId,
        1,
        { ...canonical.source, signedUrl: "secret" },
        new AbortController().signal,
      ),
    ).rejects.toThrow();
    expect(h.fetch).toHaveBeenCalledOnce();
  });
  it("returns CAS conflicts without resubmitting a stale command", async () => {
    const h = setup({ applied: false, state: canonical });
    const response = await commitPlayback(
      h.client,
      command,
      new AbortController().signal,
    );
    expect(response).toEqual({ applied: false, state: canonical });
    expect(h.fetch).toHaveBeenCalledOnce();
  });
  it("validates command input and aborted actions before network access", async () => {
    const h = setup({ applied: true, state: canonical });
    await expect(
      commitPlayback(
        h.client,
        { ...command, position: NaN },
        new AbortController().signal,
      ),
    ).rejects.toThrow();
    await expect(
      commitPlayback(
        h.client,
        { ...command, expectedRev: Number.MAX_SAFE_INTEGER },
        new AbortController().signal,
      ),
    ).rejects.toThrow();
    const aborted = new AbortController();
    aborted.abort();
    await expect(
      commitPlayback(h.client, command, aborted.signal),
    ).rejects.toThrow("ยกเลิก");
    expect(h.fetch).not.toHaveBeenCalled();
  });
  it("redacts permission errors and rejects malformed server state", async () => {
    const denied = setup({ code: "42501", message: "private SQL detail" }, 403);
    await expect(
      commitPlayback(denied.client, command, new AbortController().signal),
    ).rejects.toThrow("ไม่มีสิทธิ์");
    const malformed = setup({ applied: true, state: { rev: 2 } });
    await expect(
      commitPlayback(malformed.client, command, new AbortController().signal),
    ).rejects.toThrow("ไม่ถูกต้อง");
  });
  it("reads only server_time when sampling clock and never opens a socket", async () => {
    const h = setup("2026-12-11T00:00:00Z");
    expect(await fetchServerTime(h.client, new AbortController().signal)).toBe(
      "2026-12-11T00:00:00Z",
    );
    expect(h.client.getChannels()).toHaveLength(0);
    expect(h.fetch).toHaveBeenCalledOnce();
  });
});
