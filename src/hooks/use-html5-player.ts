"use client";

import { useEffect, useRef, useState } from "react";
import { Html5Adapter, mediaErrorMessage } from "@/lib/player/html5-adapter";
import { resolveHtml5Source } from "@/lib/player/html5-source";
import { SyncEngine, type SyncView } from "@/lib/player/sync-engine";
import { ServerClock, calibrateClock } from "@/lib/player/server-clock";
import { getBrowserClient } from "@/lib/supabase/browser";
import {
  commitPlayback,
  commitSource,
  fetchServerTime,
} from "@/lib/room/playback-rpc";
import type { Room } from "@/lib/room/realtime-model";
import type { Source } from "@/lib/player/types";
import { sameSource, type PlaybackState } from "@/lib/player/state";

type Runtime = {
  engine: SyncEngine;
  adapter: Html5Adapter;
  stop: AbortController;
  calibrate: (reset?: boolean) => Promise<void>;
};
const initial: SyncView = {
  status: "idle",
  revision: null,
  drift: 0,
  message: "",
};
export function useHtml5Player(
  room: Room,
  self: string,
  connected: boolean,
  onReadiness: (ready: boolean) => void,
  onRefresh: () => void,
) {
  const video = useRef<HTMLVideoElement>(null);
  const runtime = useRef<Runtime | null>(null);
  const context = useRef({ room, self, connected });
  const [sync, setSync] = useState(initial);
  const [playback, setPlayback] = useState<PlaybackState | null>(null);
  const [chatOnly, setChatOnly] = useState(false);
  const mode = useRef(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [mediaReady, setMediaReady] = useState(false);
  const commandPending = useRef(false);
  const lastCommand = useRef(-Infinity);
  useEffect(() => {
    context.current = { room, self, connected };
  }, [room, self, connected]);
  const roomId = room.id;

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    const client = getBrowserClient();
    const clock = new ServerClock();
    const stop = new AbortController();
    let failedMedia = false;
    let loading = false;
    const adapter = new Html5Adapter(
      element,
      (source, signal) => resolveHtml5Source(client, source, roomId, signal),
      () => engine.reload(),
    );
    const engine = new SyncEngine(
      adapter,
      () => clock.read(),
      (view) => {
        loading = view.status === "loading";
        if (loading) failedMedia = false;
        if (view.status === "error") failedMedia = true;
        setSync(view);
        setPlayback(engine.canonical());
        update();
      },
    );
    const instance: Runtime = { engine, adapter, stop, calibrate: sample };
    runtime.current = instance;
    let sampling: AbortController | null = null;
    async function sample(reset = false) {
      if (reset) {
        sampling?.abort();
        clock.reset();
      }
      if (
        (sampling && !reset) ||
        stop.signal.aborted ||
        !context.current.connected
      )
        return;
      const sampleAbort = new AbortController();
      sampling = sampleAbort;
      try {
        await calibrateClock(
          clock,
          (signal) => fetchServerTime(client, signal),
          AbortSignal.any([stop.signal, sampleAbort.signal]),
        );
        if (!stop.signal.aborted && !sampleAbort.signal.aborted) engine.tick();
      } finally {
        if (sampling === sampleAbort) sampling = null;
      }
    }
    const update = () => {
      if (stop.signal.aborted) return;
      const snapshot = adapter.snapshot();
      const ready = snapshot.ready && !failedMedia && !loading;
      setMediaReady(ready);
      setPosition(snapshot.position);
      setDuration(snapshot.duration ?? 0);
      onReadiness(ready);
    };
    const failed = () => {
      if (stop.signal.aborted) return;
      setError(mediaErrorMessage(element.error));
      failedMedia = true;
      setMediaReady(false);
      onReadiness(false);
      engine.setCanPlay(false);
    };
    for (const event of [
      "canplay",
      "waiting",
      "stalled",
      "emptied",
      "timeupdate",
      "durationchange",
      "pause",
      "playing",
    ])
      element.addEventListener(event, update);
    element.addEventListener("error", failed);
    const visible = () => {
      if (document.visibilityState === "visible") {
        void sample(true);
        engine.tick();
      }
    };
    document.addEventListener("visibilitychange", visible);
    const tick = setInterval(() => {
      engine.tick();
      update();
    }, 1000);
    const resample = setInterval(() => {
      void sample();
    }, 60_000);
    engine.setConnected(context.current.connected);
    engine.accept(context.current.room.state);
    void sample();
    return () => {
      stop.abort();
      clearInterval(tick);
      clearInterval(resample);
      document.removeEventListener("visibilitychange", visible);
      for (const event of [
        "canplay",
        "waiting",
        "stalled",
        "emptied",
        "timeupdate",
        "durationchange",
        "pause",
        "playing",
      ])
        element.removeEventListener(event, update);
      element.removeEventListener("error", failed);
      engine.stop();
      adapter.dispose();
      runtime.current = null;
      onReadiness(false);
    };
  }, [roomId, onReadiness]);

  useEffect(() => {
    const instance = runtime.current;
    if (!instance) return;
    instance.engine.setConnected(connected);
    void instance.calibrate(true);
  }, [connected]);
  useEffect(() => {
    const engine = runtime.current?.engine;
    if (!engine) return;
    const previous = engine.canonical()?.source ?? null;
    const accepted = engine.accept(room.state);
    if (
      accepted === "accepted" &&
      !sameSource(previous, engine.canonical()?.source ?? null)
    ) {
      setError("");
      engine.setCanPlay(!mode.current);
    }
  }, [room.state]);
  useEffect(() => {
    mode.current = chatOnly;
    runtime.current?.engine.setCanPlay(!chatOnly);
    if (chatOnly) onReadiness(false);
  }, [chatOnly, onReadiness]);

  async function command(
    status: "playing" | "paused",
    at: number,
    source?: Source,
    expectedSourceRef?: string,
  ) {
    const instance = runtime.current;
    const latest = context.current;
    const canonical = instance?.engine.canonical();
    if (!instance || !canonical || commandPending.current || !latest.connected)
      return false;
    if (
      expectedSourceRef !== undefined &&
      canonical.source?.ref !== expectedSourceRef
    ) {
      setError("วิดีโอเปลี่ยนแล้ว กรุณาลองใหม่");
      return false;
    }
    if (latest.room.host_only_control && latest.room.host_id !== latest.self) {
      setError("เฉพาะเจ้าของห้องควบคุมวิดีโอได้");
      return false;
    }
    if (performance.now() - lastCommand.current < 500) {
      setError("กรุณารอสักครู่ก่อนส่งคำสั่งถัดไป");
      return false;
    }
    commandPending.current = true;
    lastCommand.current = performance.now();
    setBusy(true);
    setError("");
    try {
      const signal = AbortSignal.any([
        instance.stop.signal,
        AbortSignal.timeout(10_000),
      ]);
      const result = source
        ? await commitSource(
            getBrowserClient(),
            roomId,
            canonical.rev,
            source,
            signal,
          )
        : await commitPlayback(
            getBrowserClient(),
            { roomId, expectedRev: canonical.rev, status, position: at },
            signal,
          );
      if (instance.stop.signal.aborted) return false;
      if (source) instance.engine.setCanPlay(!mode.current);
      instance.engine.accept(result.state);
      if (!result.applied) setError("สถานะห้องเปลี่ยนแล้ว กรุณาตรวจสอบและสั่งใหม่");
      return result.applied;
    } catch (cause) {
      if (!instance.stop.signal.aborted)
        setError(cause instanceof Error ? cause.message : "ส่งคำสั่งไม่สำเร็จ");
      return false;
    } finally {
      commandPending.current = false;
      if (!instance.stop.signal.aborted) {
        setBusy(false);
        onRefresh();
      }
    }
  }
  function unlock() {
    const instance = runtime.current;
    const element = video.current;
    if (!instance || !element || !context.current.connected || chatOnly) return;
    // This play call must be synchronous inside the actual click gesture.
    const source = instance.engine.canonical()?.source?.ref;
    void element
      .play()
      .then(() => {
        if (
          instance.stop.signal.aborted ||
          source !== instance.engine.canonical()?.source?.ref
        )
          return;
        if (instance.engine.canonical()?.status !== "playing") element.pause();
        instance.engine.retryAfterGesture();
      })
      .catch(() => {
        if (!instance.stop.signal.aborted)
          setError("เบราว์เซอร์ยังไม่อนุญาตให้เล่น ลองแตะอีกครั้งหรือใช้โหมดแชท");
      });
  }
  function retry() {
    setError("");
    runtime.current?.engine.setCanPlay(!chatOnly);
    runtime.current?.engine.reload();
    onRefresh();
  }
  return {
    video,
    sync,
    playback,
    chatOnly,
    setChatOnly,
    error,
    busy,
    position,
    duration,
    mediaReady,
    command,
    unlock,
    retry,
  };
}
