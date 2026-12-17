"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ensureSession, getBrowserClient } from "@/lib/supabase/browser";
import { youtubeResults } from "@/lib/youtube/contracts";
import type { PlaybackState } from "@/lib/player/state";

const modeSchema = z.object({
  enabled: z.boolean(),
  revision: z.number().int().nonnegative(),
});
export function randomMusicBatch<T>(
  items: readonly T[],
  random = Math.random,
): T[] {
  const pool = [...items];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j]!, pool[i]!];
  }
  return pool.slice(0, 3);
}
export function useRoomRandom({
  roomId,
  host,
  connected,
  playback,
  count,
  queueBusy,
  waitForPlayer,
  enqueue,
}: {
  roomId: string;
  host: boolean;
  connected: boolean;
  playback: PlaybackState | null;
  count: number;
  queueBusy: boolean;
  waitForPlayer: boolean;
  enqueue: (url: string, title?: string) => Promise<boolean>;
}) {
  const [mode, setMode] = useState<z.infer<typeof modeSchema> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const latest = useRef({ mode, enqueue });
  const running = useRef(false);
  const lifetime = useRef<AbortController | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    lifetime.current = abort;
    return () => abort.abort();
  }, [roomId, connected]);
  const attempted = useRef("");
  useEffect(() => {
    latest.current = { mode, enqueue };
  }, [mode, enqueue]);
  const rpc = useCallback(
    async (
      name: string,
      args: Record<string, unknown>,
      signal: AbortSignal,
    ) => {
      const result = await (getBrowserClient() as unknown as SupabaseClient)
        .rpc(name, args)
        .abortSignal(signal);
      if (result.error)
        throw new Error(
          result.error.code === "40001"
            ? "การตั้งค่าเปลี่ยนแล้ว กรุณาลองใหม่"
            : "สุ่มเพลงยังไม่พร้อม กรุณาลองใหม่ภายหลัง",
        );
      return result.data as unknown;
    },
    [],
  );
  useEffect(() => {
    const abort = new AbortController();
    if (connected)
      void rpc(
        "room_random_mode",
        { p_room_id: roomId },
        AbortSignal.any([abort.signal, AbortSignal.timeout(8000)]),
      )
        .then((value) => {
          const parsed = modeSchema.safeParse(value);
          if (!abort.signal.aborted)
            setMode(parsed.success ? parsed.data : null);
        })
        .catch(() => {
          if (!abort.signal.aborted) setMode(null);
        });
    return () => abort.abort();
  }, [connected, roomId, rpc]);
  useEffect(() => {
    if (
      !host ||
      !connected ||
      !mode?.enabled ||
      waitForPlayer ||
      !playback ||
      playback.source ||
      count ||
      queueBusy ||
      running.current
    )
      return;
    const key = `${roomId}:${playback.rev}:${mode.revision}:${retry}`;
    if (attempted.current === key) return;
    const abort = lifetime.current;
    if (!abort || abort.signal.aborted) return;
    // Defer so StrictMode's setup/cleanup probe does not consume the lease.
    void Promise.resolve().then(async () => {
      if (abort.signal.aborted || running.current || attempted.current === key)
        return;
      attempted.current = key;
      running.current = true;
      setBusy(true);
      setError("");
      try {
        const signal = AbortSignal.any([
          abort.signal,
          AbortSignal.timeout(15000),
        ]);
        const lease = await rpc(
          "claim_room_random",
          { p_room_id: roomId },
          signal,
        );
        if (typeof lease !== "string") return;
        const session = await ensureSession();
        const response = await fetch(
          `/api/youtube/search?${new URLSearchParams({ roomId, mode: "popular" })}`,
          {
            cache: "no-store",
            signal,
            headers: { Authorization: `Bearer ${session.access_token}` },
          },
        );
        const value: unknown = await response.json();
        const parsed = youtubeResults.safeParse(value);
        if (!response.ok || !parsed.success || !parsed.data.items.length)
          throw new Error("ยังหาเพลงสุ่มไม่ได้ กรุณาลองใหม่ หรือเพิ่มเพลงเอง");
        for (const item of randomMusicBatch(parsed.data.items)) {
          if (abort.signal.aborted || !latest.current.mode?.enabled) break;
          if (
            !(await latest.current.enqueue(
              `https://www.youtube.com/watch?v=${item.videoId}`,
              item.title,
            ))
          )
            break;
        }
      } catch (error) {
        if (!abort.signal.aborted)
          setError(error instanceof Error ? error.message : "สุ่มเพลงไม่สำเร็จ");
      } finally {
        running.current = false;
        if (!abort.signal.aborted) setBusy(false);
      }
    });
    // Revision changes after the first successful admission are expected: do not
    // cancel the remaining two songs. A new room/unmount does cancel capture work.
  }, [
    host,
    connected,
    mode?.enabled,
    mode?.revision,
    playback,
    count,
    queueBusy,
    waitForPlayer,
    retry,
    roomId,
    rpc,
  ]);
  async function toggle() {
    if (!host || !connected || !mode || busy) return;
    setBusy(true);
    setError("");
    try {
      setMode(
        modeSchema.parse(
          await rpc(
            "room_random_mode",
            {
              p_room_id: roomId,
              p_enabled: !mode.enabled,
              p_revision: mode.revision,
            },
            AbortSignal.timeout(8000),
          ),
        ),
      );
    } catch {
      setError("เปลี่ยนการสุ่มไม่สำเร็จ กรุณาลองใหม่");
    } finally {
      setBusy(false);
    }
  }
  return {
    enabled: mode?.enabled ?? false,
    available: !!mode,
    busy,
    error,
    toggle,
    retry: () => setRetry((value) => value + 1),
  };
}
