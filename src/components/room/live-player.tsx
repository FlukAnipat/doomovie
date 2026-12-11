"use client";

import { useEffect, useRef, useState } from "react";
import { Film, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useHtml5Player } from "@/hooks/use-html5-player";
import { LinkSourceDialog } from "@/components/video-source/link-source-dialog";
import { playbackStateSchema } from "@/lib/player/state";
import type { Room } from "@/lib/room/realtime-model";
import styles from "./live-room.module.css";
import { PlaybackControls } from "./playback-controls";
import { togglePlayerFullscreen } from "@/lib/player/fullscreen";
export function LivePlayer({
  room,
  self,
  connected,
  onReadiness,
  onRefresh,
}: {
  room: Room;
  self: string;
  connected: boolean;
  onReadiness: (ready: boolean) => void;
  onRefresh: () => void;
}) {
  const { video: videoRef, ...player } = useHtml5Player(
    room,
    self,
    connected,
    onReadiness,
    onRefresh,
  );
  const parsed = playbackStateSchema.safeParse(room.state);
  const canonical = player.playback ?? (parsed.success ? parsed.data : null);
  const source = canonical?.source;
  const canControl =
    connected && (!room.host_only_control || room.host_id === self);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [localNotice, setLocalNotice] = useState("");
  useEffect(() => {
    const changed = () =>
      setFullscreen(document.fullscreenElement === stage.current);
    const video = videoRef.current;
    const nativeEnter = () => setFullscreen(true);
    const nativeExit = () => setFullscreen(false);
    document.addEventListener("fullscreenchange", changed);
    video?.addEventListener("webkitbeginfullscreen", nativeEnter);
    video?.addEventListener("webkitendfullscreen", nativeExit);
    return () => {
      document.removeEventListener("fullscreenchange", changed);
      video?.removeEventListener("webkitbeginfullscreen", nativeEnter);
      video?.removeEventListener("webkitendfullscreen", nativeExit);
    };
  }, [videoRef]);
  async function toggleFullscreen() {
    try {
      if (stage.current)
        await togglePlayerFullscreen(stage.current, videoRef.current);
    } catch (error) {
      setLocalNotice(
        error instanceof Error ? error.message : "เปิดเต็มจอไม่สำเร็จ",
      );
    }
  }
  const html5 = source?.provider === "html5";
  const ready =
    html5 &&
    !player.chatOnly &&
    player.sync.status !== "loading" &&
    player.mediaReady;
  const statusText = {
    idle: "รอเลือกวิดีโอ",
    loading: "กำลังโหลดวิดีโอ…",
    synced: "ซิงก์กับห้องแล้ว",
    limited: "กำลังรอความพร้อมของวิดีโอ",
    offline: "รอเชื่อมต่อห้อง",
    "chat-only": "โหมดแชทอย่างเดียว",
    "clock-pending": "กำลังเทียบเวลาเซิร์ฟเวอร์…",
    "awaiting-gesture": "แตะเพื่ออนุญาตให้เล่น",
    error: "ซิงก์ไม่สำเร็จ",
  }[player.sync.status];
  return (
    <section className={styles.player} aria-label="เครื่องเล่น HTML5">
      <div
        ref={stage}
        className={`${styles.stage} ${styles.videoStage}`}
        data-testid="live-room-stage"
      >
        <video
          ref={videoRef}
          className={styles.video}
          playsInline
          preload="metadata"
          muted={muted}
          disablePictureInPicture
          disableRemotePlayback
          aria-label="วิดีโอของห้อง"
          hidden={!html5 || player.chatOnly}
        >
          <track kind="captions" label="คำบรรยาย" srcLang="th" />
        </video>
        {(!source || !html5 || player.chatOnly) && (
          <div className={styles.stageContent}>
            <span className={styles.stageIcon}>
              <Film size={32} aria-hidden="true" />
            </span>
            <h2>
              {!source
                ? "ห้องพร้อมแล้ว"
                : player.chatOnly
                  ? "อยู่คุยด้วยกันได้เสมอ"
                  : "แหล่งนี้ยังไม่เปิดใช้งาน"}
            </h2>
            <p>
              {!source
                ? "เพิ่มลิงก์วิดีโอที่มีสิทธิ์ใช้งาน แล้วเริ่มดูด้วยกัน"
                : "เลือกวิดีโอ HTML5 หรือคุยในแชทระหว่างรอ"}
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
      {localNotice && (
        <p className="small muted" role="status">
          {localNotice}
        </p>
      )}
      <div className={styles.playerToolbar}>
        <div>
          <h2>
            {source?.title || (source ? "วิดีโอของห้อง" : "เลือกเรื่องที่จะดูด้วยกัน")}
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
                setSourceOpen(true);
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
        open={sourceOpen}
        onOpenChange={setSourceOpen}
        canLoad={canControl && !player.busy}
        onLoad={(source) => player.command("paused", 0, source)}
      />
    </section>
  );
}
