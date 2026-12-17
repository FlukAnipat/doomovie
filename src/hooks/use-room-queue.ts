"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getBrowserClient } from "@/lib/supabase/browser";
import {
  queueRpc,
  queueSelection,
  type QueueItem,
  type QueueCurrent,
  type queueResultSchema,
} from "@/lib/room/queue";
import type { z } from "zod";
import { subscribeQueueInvalidation } from "@/lib/room/queue-updates";
import type { PlaybackState } from "@/lib/player/state";
import { recordPlaybackDiagnostic } from "@/lib/player/playback-diagnostics";

export function useRoomQueue({
  roomId,
  connected,
  canControl,
  canQueue,
  host,
  waitForPlayer,
  playback,
  ended,
  endPosition,
  acceptState,
}: {
  roomId: string;
  connected: boolean;
  canControl: boolean;
  canQueue: boolean;
  host: boolean;
  waitForPlayer: boolean;
  playback: PlaybackState | null;
  ended: boolean;
  endPosition: number;
  acceptState: (state: unknown) => void;
}) {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [current, setCurrent] = useState<QueueCurrent>(null);
  const [currentRef, setCurrentRef] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const lifecycle = useRef<AbortController | null>(null);
  const mutation = useRef(false);
  const version = useRef(0);
  const endedRevision = useRef(-1);
  const completionAttempts = useRef({ rev: -1, count: 0 });
  const completionTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [completionRetry, setCompletionRetry] = useState(0);
  const retry = useRef<{ key: string; id: string } | null>(null);
  const latestQueueRev = useRef(-1);
  const refreshRef = useRef<(() => void) | null>(null);
  const apply = useCallback(
    (result: z.infer<typeof queueResultSchema>) => {
      acceptState(result.state);
      if (result.queueRev < latestQueueRev.current) return;
      latestQueueRev.current = result.queueRev;
      setItems(result.items);
      setCurrent(result.current);
      setCurrentRef(result.state.source?.ref ?? null);
    },
    [acceptState],
  );
  const client = () => getBrowserClient() as unknown as SupabaseClient;
  useEffect(() => {
    const stop = new AbortController();
    lifecycle.current = stop;
    let reading = false;
    let dirty = false;
    async function refresh() {
      if (stop.signal.aborted) return;
      if (reading || mutation.current) {
        dirty = true;
        return;
      }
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
          apply(result);
        }
      } catch {
        /* Optional queue setup must not break current playback. Mutation errors are visible. */
      } finally {
        reading = false;
        if (dirty && !stop.signal.aborted) {
          dirty = false;
          void refresh();
        }
      }
    }
    refreshRef.current = () => {
      void refresh();
    };
    const unsubscribe = subscribeQueueInvalidation(roomId, () => {
      if (connected) void refresh();
    });
    if (connected) void refresh();
    const timer = connected
      ? setInterval(() => {
          void refresh();
        }, 15000)
      : undefined;
    return () => {
      stop.abort();
      if (completionTimer.current) clearTimeout(completionTimer.current);
      completionTimer.current = null;
      endedRevision.current = -1;
      clearInterval(timer);
      unsubscribe();
      refreshRef.current = null;
    };
  }, [roomId, connected, apply]);
  const run = useCallback(
    async (
      name: Parameters<typeof queueRpc>[1],
      args: Record<string, string | number | boolean>,
      success: string,
    ) => {
      const stop = lifecycle.current;
      if (
        !connected ||
        !(name === "enqueue_room_youtube" || name === "remove_room_queue_item"
          ? canQueue
          : canControl) ||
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
        apply(result);
        if (name === "advance_room_queue" && args.p_finished)
          recordPlaybackDiagnostic("queue-completion", {
            applied: result.applied,
          });
        if (
          name === "advance_room_queue" &&
          args.p_finished &&
          result.applied &&
          result.state.status === "paused" &&
          result.state.source !== null &&
          result.items.length === 0
        ) {
          setError("ล้างเพลงที่จบแล้วไม่สำเร็จ กรุณาลองใหม่ภายหลัง");
        }
        setNotice(
          result.applied
            ? name === "advance_room_queue" &&
              args.p_finished &&
              result.state.source === null
              ? "เล่นครบคิวแล้ว · ห้องว่าง เพิ่มเพลงใหม่ได้เลย"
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
        if (!stop.signal.aborted) {
          setBusy(false);
          refreshRef.current?.();
        }
      }
    },
    [apply, canControl, canQueue, connected, roomId],
  );
  const canFinish =
    host &&
    connected &&
    ended &&
    playback?.status === "playing" &&
    playback.source?.provider === "youtube";
  const next = useCallback(
    (finished = false) => {
      if (!playback || (finished && !canFinish)) return Promise.resolve(false);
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
    [canFinish, endPosition, playback, run],
  );
  useEffect(() => {
    if (
      !canFinish ||
      // Advancing starts the server clock immediately. When the only member
      // cannot start the next song, keep that item queued. Clear a final
      // completion normally, and never delay the queue for other members.
      (waitForPlayer && items.length > 0) ||
      endedRevision.current === playback.rev ||
      mutation.current
    )
      return;
    if (completionAttempts.current.rev !== playback.rev)
      completionAttempts.current = { rev: playback.rev, count: 0 };
    if (completionAttempts.current.count >= 3) return;
    completionAttempts.current.count++;
    endedRevision.current = playback.rev;
    const rev = playback.rev;
    const stop = lifecycle.current;
    void Promise.resolve().then(async () => {
      const ok = await next(true);
      if (ok || stop?.signal.aborted || completionAttempts.current.count >= 3)
        return;
      completionTimer.current = setTimeout(() => {
        completionTimer.current = null;
        if (stop?.signal.aborted || endedRevision.current !== rev) return;
        endedRevision.current = -1;
        setCompletionRetry((value) => value + 1);
      }, completionAttempts.current.count * 1500);
    });
  }, [
    busy,
    completionRetry,
    canFinish,
    next,
    playback,
    waitForPlayer,
    items.length,
  ]);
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
    current: currentRef === playback?.source?.ref ? current : null,
    busy,
    error,
    notice,
    enqueue,
    next: () => next(),
    finish: () => next(true),
    remove: (id: string) =>
      run("remove_room_queue_item", { p_item_id: id }, "ลบออกจากคิวแล้ว"),
    dismiss: () =>
      playback
        ? run(
            "dismiss_room_queue_current",
            { p_expected_rev: playback.rev },
            "นำเพลงปัจจุบันออกแล้ว",
          )
        : Promise.resolve(false),
  };
}
