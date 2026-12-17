"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname } from "next/navigation";
import {
  Film,
  Plus,
  SquarePlay,
  MonitorPlay,
  PictureInPicture2,
  Volume2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRoomPlayer } from "@/hooks/use-room-player";
import { LinkSourceDialog } from "@/components/video-source/link-source-dialog";
import { playbackStateSchema } from "@/lib/player/state";
import type { Room } from "@/lib/room/realtime-model";
import styles from "./live-room.module.css";
import { PlaybackControls } from "./playback-controls";
import { usePlayerFullscreen } from "@/hooks/use-player-fullscreen";
import { usePlayerWindow } from "@/hooks/use-player-window";
import { YouTubeDisclosure } from "@/components/video-source/youtube-consent";
import { RoomSourceContext } from "./room-source-context";
import { sourceMenu, sourceSection } from "@/lib/source/sections";
import { useRoomQueue } from "@/hooks/use-room-queue";
import { QueuePanel } from "./queue-panel";
import { TransportDock } from "./transport-dock";
import { RoomPerson } from "./room-people";
import { useSourceAccess } from "./source-access";
import { useRoomRandom } from "@/hooks/use-room-random";
import { useWaitingTrackTitle } from "@/hooks/use-waiting-track-title";
import { PlaybackDiagnostics } from "./playback-diagnostics";

// Do not expand the details column (and resize the iframe) for every brief
// buffering, seeking or queue transition. Genuine autoplay blocks are immediate.
function PlaybackHelp({
  immediate,
  children,
}: {
  immediate: boolean;
  children: React.ReactNode;
}) {
  const [delayed, setDelayed] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setDelayed(true), 1500);
    return () => clearTimeout(timer);
  }, []);
  return immediate || delayed ? children : null;
}

export function LivePlayer({
  room,
  self,
  soloHost,
  connected,
  recovering = false,
  onReadiness,
  onRefresh,
  children,
}: {
  room: Room;
  self: string;
  soloHost: boolean;
  connected: boolean;
  recovering?: boolean;
  onReadiness: (ready: boolean) => void;
  onRefresh: () => void;
  children?: React.ReactNode;
}) {
  const [sourceOpen, setSourceOpen] = useState(false);
  const { allowed: sourceAccess } = useSourceAccess();
  const [screenActive, setScreenActive] = useState(false);
  const [screenTarget, setScreenTarget] = useState<HTMLDivElement | null>(null);
  const [selection, setSelection] = useState({ url: "", title: "" });
  const activeSection = sourceSection(usePathname());
  const menu = sourceMenu(activeSection);
  function openSource(url = "", title = "") {
    if (!sourceAccess[activeSection]) return;
    if (menu === "youtube") {
      if (url) void queue.enqueue(url, title);
      else {
        const input = document.getElementById("source-page-link");
        input?.scrollIntoView({ block: "center", behavior: "smooth" });
        input?.focus();
      }
      return;
    }
    setSelection({ url, title: title.slice(0, 120) });
    setSourceOpen(true);
  }
  const [youtubeConsent, setYoutubeConsent] = useState(true);
  const {
    video: videoRef,
    youtube: youtubeRef,
    ...player
  } = useRoomPlayer(
    room,
    self,
    connected,
    onReadiness,
    onRefresh,
    youtubeConsent,
    sourceOpen && sourceAccess[activeSection],
    soloHost,
    recovering,
  );
  const parsed = playbackStateSchema.safeParse(room.state);
  const canonical = player.playback ?? (parsed.success ? parsed.data : null);
  const source = canonical?.source;
  const waitForPlayer = soloHost && player.allWindowsHidden;
  const canControl =
    connected &&
    !screenActive &&
    (!room.host_only_control || room.host_id === self);
  const queue = useRoomQueue({
    roomId: room.id,
    connected,
    canControl,
    canQueue: connected && !screenActive && sourceAccess.youtube,
    host: room.host_id === self,
    waitForPlayer,
    playback: canonical,
    ended:
      player.endedRevision === canonical?.rev &&
      !player.chatOnly &&
      youtubeConsent,
    endPosition: player.position,
    acceptState: player.acceptState,
  });
  const [muted, setMuted] = useState(false);
  const randomMusic = useRoomRandom({
    roomId: room.id,
    host: room.host_id === self,
    connected: connected && !screenActive && sourceAccess.youtube,
    playback: canonical,
    count: queue.items.length,
    queueBusy: queue.busy,
    waitForPlayer,
    enqueue: queue.enqueue,
  });
  const stage = useRef<HTMLDivElement>(null);
  const { fullscreen, inPage, exitInPage, toggle } = usePlayerFullscreen(
    stage,
    videoRef,
  );
  const [localNotice, setLocalNotice] = useState("");
  async function toggleFullscreen() {
    try {
      playerWindow.close();
      await toggle();
    } catch (error) {
      setLocalNotice(
        error instanceof Error ? error.message : "เปิดเต็มจอไม่สำเร็จ",
      );
    }
  }
  const html5 = source?.provider === "html5";
  const isYouTube = source?.provider === "youtube";
  const allowPlayerWindow =
    (connected || recovering) &&
    sourceAccess.youtube &&
    youtubeConsent &&
    !player.chatOnly &&
    !screenActive &&
    !sourceOpen &&
    !fullscreen &&
    (isYouTube || (!source && randomMusic.enabled));
  const playerWindow = usePlayerWindow(
    room.id,
    allowPlayerWindow,
    connected &&
      isYouTube &&
      canonical?.status === "playing" &&
      player.actualPlaying &&
      !player.audio.muted &&
      player.audio.volume > 0,
    player.setYouTubeHost,
  );
  const { surface, close: closePlayerWindow } = playerWindow;
  const separate = !!surface && !surface.activate;
  useEffect(() => {
    if (!separate) return;
    const blocked =
      surface.automatic && player.sync.status === "awaiting-gesture";
    if (!blocked && player.sync.status !== "awaiting-visible") return;
    // Keep healthy playback in its original window. If Chrome covers it and
    // the successor can't start there, the visible room can take over.
    const restore = () => {
      if (
        document.visibilityState === "visible" &&
        (blocked || surface.controls.ownerDocument.visibilityState === "hidden")
      )
        closePlayerWindow();
    };
    document.addEventListener("visibilitychange", restore);
    restore();
    return () => document.removeEventListener("visibilitychange", restore);
  }, [separate, surface, player.sync.status, closePlayerWindow]);
  const waitingForNext =
    waitForPlayer &&
    player.endedRevision === canonical?.rev &&
    queue.items.length > 0;
  useWaitingTrackTitle(
    waitingForNext
      ? queue.items[0]?.source.title || "เพลงถัดไป"
      : source?.title || "วิดีโอของห้อง",
    isYouTube &&
      canonical?.status === "playing" &&
      !player.actualPlaying &&
      youtubeConsent &&
      !player.chatOnly &&
      connected &&
      !screenActive,
  );
  function showYouTube() {
    if (separate) {
      surface.controls.ownerDocument.defaultView?.top?.focus();
      return;
    }
    youtubeRef.current?.scrollIntoView({
      block: "nearest",
      behavior: "instant",
    });
  }
  const lastAutoSource = useRef<string | null>(null);
  const autoSource = isYouTube ? source.ref : null;
  useEffect(() => {
    if (autoSource === lastAutoSource.current) return;
    lastAutoSource.current = autoSource;
    if (
      autoSource &&
      !separate &&
      canonical?.status === "playing" &&
      youtubeConsent &&
      !player.chatOnly
    ) {
      stage.current?.scrollIntoView({ block: "nearest", behavior: "instant" });
    }
  }, [
    autoSource,
    canonical?.status,
    player.chatOnly,
    youtubeConsent,
    separate,
  ]);
  const ready =
    (html5 || isYouTube) &&
    !player.chatOnly &&
    player.sync.status !== "loading" &&
    player.mediaReady;
  function toggleSharedPlayback() {
    if (!source || !canControl || !ready || player.busy || queue.busy) return;
    const ended =
      player.duration > 0 && player.position >= player.duration - 0.05;
    if (canonical?.status !== "playing" || ended) showYouTube();
    void player.command(
      canonical?.status === "playing" && !ended ? "paused" : "playing",
      ended ? 0 : player.position,
      undefined,
      source.ref,
    );
  }
  const statusText = {
    idle: "รอเลือกวิดีโอ",
    loading: "กำลังโหลดวิดีโอ…",
    synced:
      isYouTube && canonical?.status === "paused"
        ? "ห้องหยุดอยู่"
        : isYouTube && !player.actualPlaying
          ? "รอตัวเล่นเริ่มในเครื่องนี้"
          : "ซิงก์กับห้องแล้ว",
    limited:
      isYouTube && !player.mediaReady
        ? "กำลังโหลดวิดีโอ…"
        : player.sync.message || "กำลังรอความพร้อมของวิดีโอ",
    offline: "รอเชื่อมต่อห้อง",
    "chat-only": player.error ? "เล่นวิดีโอไม่สำเร็จ" : "โหมดแชทอย่างเดียว",
    "clock-pending": "กำลังตั้งเวลาให้ตรงกับห้อง…",
    "awaiting-gesture": "แตะเพื่ออนุญาตให้เล่น",
    starting: "รอให้ตัวเล่นเริ่มเล่นในเครื่องนี้",
    "awaiting-visible": "เครื่องนี้ยังไม่เริ่มเพลง · กลับมาหน้าตัวเล่นเพื่อซิงก์กับห้อง",
    error: "ซิงก์ไม่สำเร็จ",
  }[player.sync.status];
  return (
    <RoomSourceContext.Provider
      value={{
        roomId: room.id,
        canLoad:
          canControl &&
          !player.busy &&
          !queue.busy &&
          !!canonical &&
          sourceAccess[activeSection],
        canQueue:
          connected &&
          !screenActive &&
          sourceAccess.youtube &&
          !queue.busy &&
          !!canonical,
        screenTarget,
        setScreenActive,
        openSource,
        enqueue: async (url, title) => {
          const ok = await queue.enqueue(url, title);
          // A room opened on an already-finished legacy source has no new end event.
          // Advance explicitly after admission; the RPC's revision check prevents skips.
          if (
            ok &&
            isYouTube &&
            player.duration > 0 &&
            player.position >= player.duration - 0.1
          ) {
            await queue.next();
            showYouTube();
          }
          return ok;
        },
      }}
    >
      {surface?.activate &&
        createPortal(
          <button
            className="activate"
            type="button"
            disabled={!connected || (waitingForNext && queue.busy)}
            onClick={async () => {
              // The inline player may have ended while we waited for a click.
              // Keep its ENDED event intact until the server confirms the next song.
              if (waitingForNext && !(await queue.finish())) return;
              surface.activate?.();
            }}
          >
            <PictureInPicture2 size={24} aria-hidden="true" />
            <span>
              {waitingForNext
                ? queue.items[0]?.source.title || "เพลงถัดไป"
                : source?.title || "YouTube"}
            </span>
            <strong>
              {waitingForNext && queue.busy ? "กำลังโหลด…" : "เล่นในหน้าต่างนี้"}
            </strong>
          </button>,
          surface.controls,
        )}
      {separate &&
        createPortal(
          <>
            <span role="status" title={source?.title}>
              {!source
                ? "กำลังรอเพลงถัดไป"
                : player.sync.status === "error" || player.error
                  ? "โหลดไม่สำเร็จ"
                  : player.actualPlaying
                    ? source.title || "กำลังเล่นในห้อง"
                    : statusText}
            </span>
            {connected &&
            isYouTube &&
            (player.sync.status === "error" || player.error) ? (
              <button onClick={player.retry}>ลองเล่นต่อ</button>
            ) : (
              isYouTube &&
              connected &&
              canonical?.status === "playing" &&
              player.mediaReady &&
              player.endedRevision === null &&
              (player.audio.muted ||
                !player.audio.volume ||
                !player.actualPlaying) && (
                <PlaybackHelp
                  key={canonical.rev}
                  immediate={
                    player.audio.muted ||
                    !player.audio.volume ||
                    player.sync.status === "awaiting-gesture"
                  }
                >
                  <button
                    onClick={() =>
                      player.setLocalAudio(player.audio.volume || 80, false)
                    }
                  >
                    เล่นพร้อมเสียง
                  </button>
                </PlaybackHelp>
              )
            )}
          </>,
          surface.controls,
        )}
      <div className={styles.workspace}>
        <div className={styles.playerColumn}>
          <section className={styles.player} aria-label="เครื่องเล่นวิดีโอ">
            <div
              className={
                isYouTube || !source ? styles.compactPlayer : undefined
              }
            >
              <div
                ref={stage}
                className={`${styles.stage} ${styles.videoStage} ${isYouTube && !player.chatOnly && youtubeConsent ? styles.youtubeStage : ""}`}
                data-testid="live-room-stage"
                data-player-fullscreen={inPage ? "true" : undefined}
              >
                {inPage && (
                  <button
                    className="player-fullscreen-exit"
                    onClick={exitInPage}
                  >
                    ออกจากเต็มจอ
                  </button>
                )}
                <div ref={setScreenTarget} className={styles.screenStage} />
                <video
                  ref={videoRef}
                  className={styles.video}
                  playsInline
                  preload="metadata"
                  onClick={html5 ? toggleSharedPlayback : undefined}
                  muted={muted}
                  disablePictureInPicture
                  disableRemotePlayback
                  aria-label="วิดีโอของห้อง"
                  hidden={!html5 || player.chatOnly}
                >
                  <track kind="captions" label="คำบรรยาย" srcLang="th" />
                </video>
                <div
                  ref={youtubeRef}
                  className={styles.youtubeFrame}
                  hidden={
                    !isYouTube ||
                    separate ||
                    player.chatOnly ||
                    !youtubeConsent ||
                    sourceOpen
                  }
                />
                {isYouTube && separate && (
                  <div className={styles.stageContent}>
                    <h2>วิดีโออยู่ในหน้าต่างแยก</h2>
                    <p>สลับแท็บได้เลย เปิดหน้าต่างเล็กไว้เพื่อเล่นเพลงต่อ</p>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={playerWindow.close}
                    >
                      ย้ายวิดีโอกลับมาที่ห้อง
                    </Button>
                  </div>
                )}
                {(!source ||
                  (!html5 && !isYouTube) ||
                  player.chatOnly ||
                  (isYouTube && !youtubeConsent)) && (
                  <div className={styles.stageContent}>
                    <span className={styles.stageIcon}>
                      <Film size={32} aria-hidden="true" />
                    </span>
                    <h2>
                      {!source
                        ? "คืนนี้เปิดอะไรดี?"
                        : isYouTube && !youtubeConsent
                          ? "หยุดเชื่อมต่อ YouTube ในเครื่องนี้"
                          : player.chatOnly
                            ? "อยู่คุยด้วยกันได้เสมอ"
                            : "แหล่งนี้ยังไม่เปิดใช้งาน"}
                    </h2>
                    <p>
                      {!source
                        ? "ค้นหาเพลงหรือวางลิงก์ YouTube แล้วกดเข้าคิวได้เลย"
                        : isYouTube && !youtubeConsent
                          ? "กดปุ่มเปิดการเชื่อมต่อที่แถบด้านล่างเพื่อกลับมารับชม"
                          : "เลือกวิดีโอหรือคุยในแชทระหว่างรอ"}
                    </p>
                  </div>
                )}
                {html5 &&
                  !player.chatOnly &&
                  (player.sync.status === "loading" ||
                    player.sync.status === "awaiting-gesture") && (
                    <div className={styles.videoOverlay}>
                      {player.sync.status === "loading" && <p>{statusText}</p>}
                      {player.sync.status === "awaiting-gesture" && (
                        <Button onClick={player.unlock}>แตะเพื่อเล่น</Button>
                      )}
                    </div>
                  )}
                {html5 && !player.chatOnly && (
                  <PlaybackControls
                    key={source.ref}
                    playing={canonical?.status === "playing"}
                    position={player.position}
                    duration={player.duration}
                    canControl={canControl}
                    ready={ready}
                    busy={player.busy}
                    muted={muted}
                    fullscreen={fullscreen}
                    onToggle={() => {
                      const ended =
                        player.duration > 0 &&
                        player.position >= player.duration - 0.05;
                      void player.command(
                        ended
                          ? "playing"
                          : canonical?.status === "playing"
                            ? "paused"
                            : "playing",
                        ended ? 0 : player.position,
                        undefined,
                        source.ref,
                      );
                    }}
                    onSeek={(position) =>
                      player.command(
                        canonical?.status ?? "paused",
                        position,
                        undefined,
                        source.ref,
                      )
                    }
                    onMute={() => setMuted(!muted)}
                    onFullscreen={() => {
                      void toggleFullscreen();
                    }}
                  />
                )}
              </div>
              {(isYouTube || !source) && (
                <div className={styles.trackOverview}>
                  <span className={styles.trackEyebrow}>
                    <SquarePlay size={15} aria-hidden="true" />
                    YouTube
                  </span>
                  <h2 title={source?.title}>
                    {source?.title || (source ? "วิดีโอของห้อง" : "เพลงของค่ำคืนนี้")}
                  </h2>
                  {queue.current && (
                    <p className={styles.queueAdder}>
                      ขอโดย{" "}
                      <RoomPerson
                        userId={queue.current.addedBy}
                        fallback={queue.current.addedName || "สมาชิก"}
                      />
                    </p>
                  )}
                  <h3 className="sr-only">ควบคุม YouTube ทั้งห้อง</h3>
                  <p className="sr-only">
                    {canonical?.status === "paused"
                      ? canControl
                        ? "ห้องหยุดอยู่ · กดเล่นจากแถบด้านล่างเพื่อเริ่มพร้อมกัน"
                        : "ห้องหยุดอยู่ · รอเจ้าของห้องกด “เล่นทั้งห้อง” ปุ่มเล่นบน YouTube ไม่เปลี่ยนสถานะห้อง"
                      : "ห้องกำลังเล่น · ระบบเริ่มให้อัตโนมัติ"}
                  </p>
                  <p className={styles.trackSync} role="status">
                    {!source
                      ? "เลือกเพลงจากรายการด้านข้าง"
                      : player.sync.status === "synced"
                        ? canonical?.status === "playing"
                          ? player.actualPlaying
                            ? "กำลังเล่นในเครื่องนี้"
                            : "ห้องกำลังเล่น · เครื่องนี้กำลังรอเริ่ม"
                          : "หยุดชั่วคราว"
                        : statusText}
                  </p>
                  <div className={styles.trackButtons}>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!source}
                      onClick={() => {
                        void toggleFullscreen();
                      }}
                    >
                      <MonitorPlay size={14} aria-hidden="true" />
                      ดูเต็มจอ
                    </Button>
                    {isYouTube &&
                      playerWindow.available &&
                      allowPlayerWindow &&
                      !surface && (
                        <Button
                          size="icon"
                          variant="ghost"
                          className={styles.windowButton}
                          aria-label="ฟังต่อเมื่อพับจอ"
                          title={
                            playerWindow.blocked
                              ? "กดเพื่อฟังต่อ หรืออนุญาตเสียงและป๊อปอัปในการตั้งค่าเว็บไซต์"
                              : "เปิดหน้าต่างเล็กเพื่อฟังต่อเมื่อพับจอ"
                          }
                          data-blocked={playerWindow.blocked || undefined}
                          disabled={
                            !connected ||
                            playerWindow.opening ||
                            player.endedRevision !== null
                          }
                          onClick={() => void playerWindow.open()}
                        >
                          <PictureInPicture2 aria-hidden="true" />
                        </Button>
                      )}
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => player.setChatOnly(!player.chatOnly)}
                    >
                      {player.chatOnly ? "กลับไปดูวิดีโอ" : "โหมดแชทอย่างเดียว"}
                    </Button>
                  </div>
                </div>
              )}
            </div>
            {isYouTube &&
              !separate &&
              youtubeConsent &&
              !player.chatOnly &&
              connected &&
              canonical?.status === "playing" &&
              player.mediaReady &&
              player.endedRevision === null &&
              (player.audio.muted || !player.actualPlaying) && (
                <PlaybackHelp
                  key={canonical.rev}
                  immediate={
                    player.audio.muted ||
                    player.sync.status === "awaiting-gesture"
                  }
                >
                  <div className={styles.localPlaybackNotice}>
                    <Button
                      className={styles.enableAudio}
                      onClick={() => {
                        showYouTube();
                        player.setLocalAudio(player.audio.volume || 80, false);
                      }}
                    >
                      <Volume2 size={17} aria-hidden="true" />
                      {player.audio.muted ? "แตะเพื่อเล่นเสียง" : "เริ่มเล่นในเครื่องนี้"}
                    </Button>
                    {canControl && !player.actualPlaying && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={player.busy || queue.busy}
                        onClick={() => {
                          showYouTube();
                          void player.command(
                            "playing",
                            0,
                            undefined,
                            source.ref,
                          );
                        }}
                      >
                        เริ่มเพลงนี้ใหม่ทั้งห้อง
                      </Button>
                    )}
                  </div>
                </PlaybackHelp>
              )}
            {allowPlayerWindow && playerWindow.error && (
              <p className="small muted" role="status">
                {playerWindow.error}
              </p>
            )}
            {isYouTube && (
              <div className={styles.youtubeDisclosure}>
                <details className={styles.playerPolicy}>
                  <summary>ข้อมูลและการใช้งาน</summary>
                  <YouTubeDisclosure />
                  <p className="small muted">
                    ผู้มีสิทธิ์ควบคุมคลิกวิดีโอหรือใช้แถบด้านล่างเพื่อเล่นหรือหยุดทั้งห้อง
                    เลือกความละเอียดจริงที่วิดีโอรองรับจากปุ่มตั้งค่าในตัวเล่น YouTube ·
                    การเล่นเมื่อเปลี่ยนแท็บขึ้นกับเบราว์เซอร์
                  </p>
                  {playerWindow.available && (
                    <>
                      <label className={styles.autoWindow}>
                        <input
                          type="checkbox"
                          checked={playerWindow.autoOpen}
                          onChange={(event) =>
                            playerWindow.changeAutoOpen(
                              event.currentTarget.checked,
                            )
                          }
                        />
                        เปิดหน้าต่างเล็กอัตโนมัติเมื่อพับจอหรือสลับแท็บ
                      </label>
                      <p className="small muted">
                        {playerWindow.autoOpen
                          ? "ใน Chrome กดไอคอนข้างที่อยู่เว็บ เลือก “การตั้งค่าเว็บไซต์” แล้วตั้ง “เสียง” และ “ป๊อปอัปและการเปลี่ยนเส้นทาง” เป็น “อนุญาต” จากนั้นโหลดหน้าห้องใหม่"
                          : "ตัวเล่นจะอยู่ในหน้าห้อง เพลงที่กำลังเล่นอาจหยุดเมื่อพับจอ และเพลงถัดไปอาจต้องรอให้กลับมาที่ห้อง"}
                      </p>
                    </>
                  )}
                  <PlaybackDiagnostics />
                </details>
              </div>
            )}
            {localNotice && (
              <p className="small muted" role="status">
                {localNotice}
              </p>
            )}
            {!isYouTube && (!!source || menu !== "youtube") && (
              <div className={styles.playerToolbar}>
                <div>
                  <h2>
                    {source?.title ||
                      (source ? "วิดีโอของห้อง" : "เลือกเรื่องที่จะดูด้วยกัน")}
                  </h2>
                  <p role="status">{statusText}</p>
                </div>
                <div className={styles.playerActions}>
                  {canControl && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={player.busy || !canonical}
                      onClick={() => {
                        openSource();
                      }}
                    >
                      <Plus aria-hidden="true" />
                      {source ? "เปลี่ยนวิดีโอ" : "เพิ่มวิดีโอ"}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => player.setChatOnly(!player.chatOnly)}
                  >
                    {player.chatOnly ? "กลับไปดูวิดีโอ" : "โหมดแชทอย่างเดียว"}
                  </Button>
                </div>
              </div>
            )}
            {(!canonical || player.error || player.sync.status === "error") && (
              <div className={styles.error} role="alert">
                <p>
                  {!canonical
                    ? "สถานะห้องไม่ถูกต้อง กรุณาเชื่อมต่อใหม่"
                    : player.error || player.sync.message}
                </p>
                <Button size="sm" variant="outline" onClick={player.retry}>
                  ลองโหลดวิดีโอใหม่
                </Button>
              </div>
            )}
            <LinkSourceDialog
              open={sourceOpen && sourceAccess[activeSection]}
              onOpenChange={setSourceOpen}
              canLoad={canControl && !player.busy}
              initialMenu={menu}
              initialUrl={selection.url}
              initialTitle={selection.title}
              showMenuTabs={false}
              onLoad={(source, startAt) => {
                if (source.provider === "youtube") setYoutubeConsent(true);
                return player.command("paused", startAt ?? 0, source);
              }}
            />
          </section>
          <QueuePanel
            randomEnabled={randomMusic.enabled}
            randomBusy={randomMusic.busy}
            randomAvailable={
              randomMusic.available && room.host_id === self && connected
            }
            randomError={randomMusic.error}
            onRandomToggle={() => void randomMusic.toggle()}
            onRandomRetry={randomMusic.retry}
            self={self}
            attribution={queue.current}
            onDismiss={queue.dismiss}
            current={source ?? null}
            playing={canonical?.status === "playing"}
            duration={player.duration}
            items={queue.items}
            canControl={canControl}
            busy={queue.busy}
            error={queue.error}
            notice={queue.notice}
            onNext={async () => {
              const ok = await queue.next();
              if (ok)
                stage.current?.scrollIntoView({
                  block: "nearest",
                  behavior: "instant",
                });
              return ok;
            }}
            onRemove={queue.remove}
          />
        </div>
        <aside className={styles.sourceBrowser} aria-label="แหล่งวิดีโอในห้อง">
          {children}
        </aside>
        {(isYouTube || !source) && (
          <TransportDock
            localPlaying={player.actualPlaying}
            localStatus={
              canonical?.status === "playing" && !player.actualPlaying
                ? statusText
                : ""
            }
            key={source?.ref ?? "empty"}
            source={source ?? null}
            playing={canonical?.status === "playing"}
            position={player.position}
            duration={player.duration}
            canControl={canControl}
            ready={ready}
            busy={player.busy || queue.busy}
            audio={player.audio}
            connected={youtubeConsent}
            canNext={queue.items.length > 0}
            onToggle={toggleSharedPlayback}
            onSeek={(position) =>
              source
                ? player.command(
                    canonical?.status ?? "paused",
                    position,
                    undefined,
                    source.ref,
                  )
                : Promise.resolve(false)
            }
            onAudio={player.setLocalAudio}
            onFullscreen={() => {
              void toggleFullscreen();
            }}
            onShowPlayer={showYouTube}
            onDisconnect={() => setYoutubeConsent(!youtubeConsent)}
            onNext={() => {
              void queue.next().then((ok) => {
                if (ok) showYouTube();
              });
            }}
          />
        )}
      </div>
    </RoomSourceContext.Provider>
  );
}
