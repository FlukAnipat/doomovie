"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getBrowserClient } from "@/lib/supabase/browser";
import { queueRpc, queueSelection, type QueueItem } from "@/lib/room/queue";
import type { PlaybackState } from "@/lib/player/state";

export function useRoomQueue({
  roomId,
  connected,
  canControl,
  host,
  playback,
  ended,
  endPosition,
  acceptState,
}: {
  roomId: string;
  connected: boolean;
  canControl: boolean;
  host: boolean;
  playback: PlaybackState | null;
  ended: boolean;
  endPosition: number;
  acceptState: (state: unknown) => void;
}) {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const lifecycle = useRef<AbortController | null>(null);
  const mutation = useRef(false);
  const version = useRef(0);
  const endedRevision = useRef(-1);
  const retry = useRef<{ key: string; id: string } | null>(null);
  const client = () => getBrowserClient() as unknown as SupabaseClient;
  useEffect(() => {
    const stop = new AbortController();
    lifecycle.current = stop;
    let reading = false;
    async function refresh() {
      if (reading || mutation.current || stop.signal.aborted) return;
      reading = true;
      const current = ++version.current;
      try {
        const result = await queueRpc(
          client(),
          "room_queue",
          { p_room_id: roomId },
          AbortSignal.any([stop.signal, AbortSignal.timeout(10_000)]),
        );
        if (!stop.signal.aborted && current === version.current) {
          setItems(result.items);
          acceptState(result.state);
        }
      } catch {
        /* Optional queue setup must not break current playback. Mutation errors are visible. */
      } finally {
        reading = false;
      }
    }
    if (connected) void refresh();
    const timer = connected
      ? setInterval(() => {
          void refresh();
        }, 5000)
      : undefined;
    return () => {
      stop.abort();
      clearInterval(timer);
    };
  }, [roomId, connected, acceptState]);
  const run = useCallback(
    async (
      name: Parameters<typeof queueRpc>[1],
      args: Record<string, string | number | boolean>,
      success: string,
    ) => {
      const stop = lifecycle.current;
      if (
        !connected ||
        !canControl ||
        !stop ||
        stop.signal.aborted ||
        mutation.current
      )
        return false;
      mutation.current = true;
      version.current++;
      setBusy(true);
      setError("");
      setNotice("");
      try {
        const result = await queueRpc(
          getBrowserClient() as unknown as SupabaseClient,
          name,
          { p_room_id: roomId, ...args },
          AbortSignal.any([stop.signal, AbortSignal.timeout(10_000)]),
        );
        if (stop.signal.aborted) return false;
        version.current++;
        setItems(result.items);
        acceptState(result.state);
        setNotice(
          result.applied
            ? name === "advance_room_queue" &&
              args.p_finished &&
              result.state.status === "paused"
              ? "เล่นครบคิวแล้ว · เพิ่มเพลงใหม่ได้เลย"
              : success
            : "โหลดสถานะคิวล่าสุดแล้ว",
        );
        return true;
      } catch (cause) {
        if (!stop.signal.aborted)
          setError(cause instanceof Error ? cause.message : "จัดคิวไม่สำเร็จ");
        return false;
      } finally {
        mutation.current = false;
        if (!stop.signal.aborted) setBusy(false);
      }
    },
    [acceptState, canControl, connected, roomId],
  );
  const next = useCallback(
    (finished = false) => {
      if (!playback || (finished && !host)) return Promise.resolve(false);
      return run(
        "advance_room_queue",
        {
          p_expected_rev: playback.rev,
          p_finished: finished,
          p_position: finished ? endPosition : playback.position,
        },
        "กำลังเล่นวิดีโอถัดไป",
      );
    },
    [endPosition, host, playback, run],
  );
  useEffect(() => {
    if (
      !ended ||
      !host ||
      !connected ||
      playback?.status !== "playing" ||
      endedRevision.current === playback.rev ||
      mutation.current
    )
      return;
    endedRevision.current = playback.rev;
    void Promise.resolve().then(() => next(true));
  }, [busy, connected, ended, host, next, playback]);
  async function enqueue(url: string, title = "") {
    try {
      const selected = queueSelection(url, title);
      const key = JSON.stringify(selected);
      // Keep the request ID after an ambiguous timeout so retry cannot duplicate admission.
      if (retry.current?.key !== key)
        retry.current = { key, id: crypto.randomUUID() };
      const ok = await run(
        "enqueue_room_youtube",
        {
          p_request_id: retry.current.id,
          p_video_id: selected.videoId,
          p_title: selected.title,
          p_start_at: selected.startAt,
        },
        "เพิ่มเข้าคิวแล้ว · ห้องว่างจะเริ่มเล่นทันที",
      );
      if (ok) retry.current = null;
      return ok;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "ลิงก์ไม่ถูกต้อง");
      return false;
    }
  }
  return {
    items,
    busy,
    error,
    notice,
    enqueue,
    next: () => next(),
    remove: (id: string) =>
      run("remove_room_queue_item", { p_item_id: id }, "ลบออกจากคิวแล้ว"),
  };
}
