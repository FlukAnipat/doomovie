"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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
import {
  playbackStateSchema,
  sameSource,
  type PlaybackState,
} from "@/lib/player/state";
import { RoomAdapter } from "@/lib/player/room-adapter";
import { YouTubeAdapter } from "@/lib/player/youtube-adapter";
import { recordPlaybackDiagnostic } from "@/lib/player/playback-diagnostics";

type Runtime = {
  engine: SyncEngine;
  adapter: RoomAdapter;
  stop: AbortController;
  calibrate: (reset?: boolean) => Promise<void>;
};
const initial: SyncView = {
  status: "idle",
  revision: null,
  drift: 0,
  message: "",
};
export function useRoomPlayer(
  room: Room,
  self: string,
  connected: boolean,
  onReadiness: (ready: boolean) => void,
  onRefresh: () => void,
  youtubeConsent: boolean,
  suspended: boolean,
  recovering = false,
) {
  const video = useRef<HTMLVideoElement>(null);
  const youtube = useRef<HTMLDivElement>(null);
  const windowHost = useRef<HTMLElement | null>(null);
  const runtime = useRef<Runtime | null>(null);
  const context = useRef({ room, self, connected, recovering });
  const [sync, setSync] = useState(initial);
  const [playback, setPlayback] = useState<PlaybackState | null>(null);
  const [chatOnly, setChatOnly] = useState(false);
  const access = useRef({ youtubeConsent, suspended, chatOnly });
  useEffect(() => {
    access.current = { youtubeConsent, suspended, chatOnly };
  }, [youtubeConsent, suspended, chatOnly]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [mediaReady, setMediaReady] = useState(false);
  const [actualPlaying, setActualPlaying] = useState(false);
  const [endedRevision, setEndedRevision] = useState<number | null>(null);
  const [audio, setAudio] = useState({ volume: 80, muted: false });
  const commandPending = useRef(false);
  const lastCommand = useRef(-Infinity);
  const nativeCommand = useRef<
    (status: "playing" | "paused", at: number, ref: string) => Promise<boolean>
  >(async () => false);
  useEffect(() => {
    nativeCommand.current = (status, at, ref) =>
      command(status, at, undefined, ref);
  });
  useEffect(() => {
    context.current = { room, self, connected, recovering };
  }, [room, self, connected, recovering]);
  const roomId = room.id;

  useEffect(() => {
    const element = video.current;
    const youtubeHost = windowHost.current ?? youtube.current;
    if (!element || !youtubeHost) return;
    const client = getBrowserClient();
    const clock = new ServerClock();
    const stop = new AbortController();
    let failedMedia = false;
    let loading = false;
    const html5 = new Html5Adapter(
      element,
      (source, signal) => resolveHtml5Source(client, source, roomId, signal),
      () => engine.reload(),
    );
    const youtubeAdapter = new YouTubeAdapter(
      youtubeHost,
      (resync, nativeStatus) => {
        if (stop.signal.aborted) return;
        const canonical = engine.canonical();
        const latest = context.current;
        const snapshot = youtubeAdapter.snapshot();
        const mayPublishNative =
          nativeStatus &&
          !loading &&
          !commandPending.current &&
          latest.connected &&
          !latest.recovering &&
          (!latest.room.host_only_control ||
            latest.room.host_id === latest.self) &&
          access.current.youtubeConsent &&
          !access.current.suspended &&
          !access.current.chatOnly &&
          canonical?.source?.provider === "youtube" &&
          canonical.status !== nativeStatus &&
          !(
            nativeStatus === "paused" &&
            snapshot.duration !== null &&
            snapshot.position >= snapshot.duration - 0.25
          );
        if (mayPublishNative && canonical?.source && nativeStatus) {
          const ref = canonical.source.ref;
          const revision = canonical.rev;
          queueMicrotask(() => {
            const latest = context.current;
            const state = engine.canonical();
            if (
              stop.signal.aborted ||
              runtime.current?.engine !== engine ||
              state?.rev !== revision ||
              state.source?.ref !== ref ||
              !latest.connected ||
              latest.recovering ||
              access.current.suspended ||
              access.current.chatOnly ||
              !access.current.youtubeConsent ||
              (latest.room.host_only_control &&
                latest.room.host_id !== latest.self)
            )
              return;
            void nativeCommand
              .current(nativeStatus, snapshot.position, ref)
              .then((applied) => {
                if (!applied && !stop.signal.aborted) engine.tick();
              });
          });
          update();
          return;
        }
        const failure = youtubeAdapter.failure();
        if (failure) {
          failedMedia = true;
          setError(failure);
          onReadiness(false);
          engine.setCanPlay(false);
        } else if (youtubeAdapter.consumeGestureRecovery())
          engine.retryAfterGesture();
        else if (resync) engine.tick();
        update();
      },
    );
    const adapter = new RoomAdapter(html5, youtubeAdapter);
    const engine = new SyncEngine(
      adapter,
      () => clock.read(),
      (view) => {
        recordPlaybackDiagnostic("sync", { status: view.status });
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
    let wasEnded = false;
    const update = () => {
      if (stop.signal.aborted) return;
      const snapshot = adapter.snapshot();
      setActualPlaying(
        snapshot.ready && snapshot.playing && !loading && !failedMedia,
      );
      const nextAudio = youtubeAdapter.audioSnapshot();
      setAudio((previous) =>
        previous.volume === nextAudio.volume &&
        previous.muted === nextAudio.muted
          ? previous
          : nextAudio,
      );
      const ready =
        snapshot.ready && !failedMedia && !loading && context.current.connected;
      const ended = !!snapshot.ended && ready;
      if (ended && !wasEnded) setEndedRevision(engine.canonical()?.rev ?? null);
      else if (!ended && wasEnded) setEndedRevision(null);
      wasEnded = ended;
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
        const state = engine.canonical();
        if (
          !windowHost.current &&
          state?.status === "playing" &&
          state.source?.provider === "youtube" &&
          context.current.connected &&
          !context.current.recovering &&
          access.current.youtubeConsent &&
          !access.current.chatOnly &&
          !access.current.suspended
        )
          youtubeAdapter.beginLocalRecovery();
        // The engine remains the only owner of source/revision alignment.
        // No direct seek/play and no room command is issued by visibility.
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
    engine.setConnected(context.current.connected, context.current.recovering);
    const first = playbackStateSchema.safeParse(context.current.room.state);
    engine.setCanPlay(
      !access.current.chatOnly &&
        !access.current.suspended &&
        (first.success && first.data.source?.provider === "youtube"
          ? access.current.youtubeConsent
          : true),
    );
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
    instance.engine.setConnected(connected, recovering);
    void instance.calibrate(true);
  }, [connected, recovering]);
  useEffect(() => {
    const engine = runtime.current?.engine;
    if (!engine) return;
    const before = engine.canonical();
    const previous = before?.source ?? null;
    const next = playbackStateSchema.safeParse(room.state);
    if (
      next.success &&
      (!before || next.data.rev > before.rev) &&
      !sameSource(previous, next.data.source)
    ) {
      engine.setCanPlay(
        !access.current.chatOnly &&
          !access.current.suspended &&
          (next.data.source?.provider === "youtube"
            ? access.current.youtubeConsent
            : true),
      );
    }
    const accepted = engine.accept(room.state);
    if (
      accepted === "accepted" &&
      !sameSource(previous, engine.canonical()?.source ?? null)
    ) {
      setError("");
    }
  }, [room.state]);
  useEffect(() => {
    const accepted = runtime.current?.engine.canonical();
    runtime.current?.engine.setCanPlay(
      !chatOnly &&
        !suspended &&
        (accepted?.source?.provider !== "youtube" || youtubeConsent),
    );
    if (
      chatOnly ||
      suspended ||
      (accepted?.source?.provider === "youtube" && !youtubeConsent)
    )
      onReadiness(false);
  }, [
    chatOnly,
    suspended,
    youtubeConsent,
    onReadiness,
    playback?.source?.provider,
  ]);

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
      const acceptResult = (state: PlaybackState) => {
        const current = instance.engine.canonical();
        const effective = current && current.rev >= state.rev ? current : state;
        instance.engine.setCanPlay(
          !access.current.chatOnly &&
            !access.current.suspended &&
            (effective.source?.provider !== "youtube" ||
              access.current.youtubeConsent),
        );
        instance.engine.accept(state);
      };
      acceptResult(result.state);
      if (!result.applied) setError("สถานะห้องเปลี่ยนแล้ว กรุณาตรวจสอบและสั่งใหม่");
      if (source?.provider === "youtube" && at > 0 && result.applied) {
        const initial = await commitPlayback(
          getBrowserClient(),
          {
            roomId,
            expectedRev: result.state.rev,
            status: "paused",
            position: at,
          },
          signal,
        );
        if (instance.stop.signal.aborted) return false;
        acceptResult(initial.state);
        if (!initial.applied)
          setError("ห้องเปลี่ยนสถานะก่อนตั้งเวลาเริ่ม ตรวจสอบเวลาก่อนเล่น");
      }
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
    runtime.current?.engine.setCanPlay(
      !chatOnly &&
        !suspended &&
        (runtime.current.engine.canonical()?.source?.provider !== "youtube" ||
          youtubeConsent),
    );
    runtime.current?.engine.reload();
    onRefresh();
  }
  const acceptState = useCallback((input: unknown) => {
    const parsed = playbackStateSchema.safeParse(input);
    if (parsed.success) runtime.current?.engine.accept(parsed.data);
  }, []);
  const setYouTubeHost = useCallback((target: HTMLElement | null) => {
    windowHost.current = target;
    const host = target ?? youtube.current;
    const instance = runtime.current;
    if (!instance || !host || !instance.adapter.youtube.setHost(host)) return;
    if (instance.engine.canonical()?.source?.provider === "youtube")
      instance.engine.reload({ newPlayer: true });
  }, []);
  const setLocalAudio = useCallback((volume: number, muted: boolean) => {
    runtime.current?.adapter.youtube.setLocalAudio(volume, muted);
    if (
      context.current.connected &&
      access.current.youtubeConsent &&
      !access.current.chatOnly &&
      !access.current.suspended &&
      runtime.current?.engine.canonical()?.status === "playing"
    ) {
      runtime.current.adapter.youtube.resumeAfterGesture();
    }
    if (Number.isFinite(volume))
      setAudio({ volume: Math.max(0, Math.min(100, volume)), muted });
  }, []);
  return {
    audio,
    setLocalAudio,
    acceptState,
    endedRevision,
    video,
    youtube,
    setYouTubeHost,
    sync,
    playback,
    chatOnly,
    setChatOnly,
    error,
    busy,
    position,
    duration,
    mediaReady,
    actualPlaying,
    command,
    unlock,
    retry,
  };
}
