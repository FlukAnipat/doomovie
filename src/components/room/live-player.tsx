"use client";

import { useState } from "react";
import { Film, Pause, Play, Plus, Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { useHtml5Player } from "@/hooks/use-html5-player";
import { directVideoUrl } from "@/lib/player/html5-source";
import { playbackStateSchema } from "@/lib/player/state";
import type { Room } from "@/lib/room/realtime-model";
import styles from "./live-room.module.css";

function timestamp(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}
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
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [rights, setRights] = useState(false);
  const [formError, setFormError] = useState("");
  const [seek, setSeek] = useState(0);
  const [muted, setMuted] = useState(false);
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
              <p>{statusText}</p>
              {player.sync.status === "awaiting-gesture" && (
                <Button onClick={player.unlock}>อนุญาตให้เล่นในเครื่องนี้</Button>
              )}
            </div>
          )}
      </div>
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
                setRights(false);
                setFormError("");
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
      {html5 && !player.chatOnly && (
        <div className={styles.playbackControls}>
          <div className={styles.playerActions}>
            <Button
              size="sm"
              disabled={!canControl || !ready || player.busy}
              onClick={() => {
                void player.command(
                  canonical?.status === "playing" ? "paused" : "playing",
                  player.position,
                );
              }}
            >
              {canonical?.status === "playing" ? (
                <Pause aria-hidden="true" />
              ) : (
                <Play aria-hidden="true" />
              )}
              {canonical?.status === "playing" ? "หยุดวิดีโอ" : "เล่นวิดีโอ"}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={!connected || !ready}
              onClick={player.unlock}
            >
              อนุญาตเล่นในเครื่องนี้
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label={muted ? "เปิดเสียง" : "ปิดเสียง"}
              onClick={() => setMuted(!muted)}
            >
              {muted ? (
                <VolumeX aria-hidden="true" />
              ) : (
                <Volume2 aria-hidden="true" />
              )}
            </Button>
            <span className="small muted">
              {timestamp(player.position)} / {timestamp(player.duration)}
            </span>
          </div>
          <form
            className={styles.seekForm}
            onSubmit={(event) => {
              event.preventDefault();
              if (ready && canControl)
                void player.command(canonical?.status ?? "paused", seek);
            }}
          >
            <label htmlFor={`seek-${room.id}`}>
              ตำแหน่งที่ต้องการกรอ: {timestamp(seek)}
            </label>
            <input
              id={`seek-${room.id}`}
              type="range"
              min={0}
              max={player.duration || 0}
              step={0.1}
              value={Math.min(seek, player.duration || 0)}
              disabled={
                !canControl || !ready || !player.duration || player.busy
              }
              onChange={(event) => setSeek(Number(event.target.value))}
            />
            <Button
              type="submit"
              size="sm"
              variant="outline"
              disabled={
                !canControl || !ready || !player.duration || player.busy
              }
            >
              ไปยังเวลา
            </Button>
          </form>
          {!canControl && (
            <p className="small muted">
              {connected
                ? "เฉพาะเจ้าของห้องควบคุมวิดีโอได้ · เสียงและการอนุญาตเล่นเป็นของเครื่องนี้"
                : "รอเชื่อมต่อก่อนควบคุมวิดีโอ"}
            </p>
          )}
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
      <Modal
        open={sourceOpen}
        onOpenChange={setSourceOpen}
        title="เพิ่มวิดีโอ HTML5"
        description="ใช้ลิงก์ HTTPS ของ MP4/WebM ที่คุณมีสิทธิ์แชร์ ไม่ใช่ลิงก์ YouTube หรือหน้าเว็บ"
      >
        <form
          className="form-stack"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!rights) {
              setFormError("กรุณายืนยันว่าคุณมีสิทธิ์ใช้งานวิดีโอนี้");
              return;
            }
            if (!canControl || player.busy) return;
            let ref: string;
            try {
              ref = directVideoUrl(url);
            } catch {
              setFormError(
                "กรอกลิงก์ HTTPS ที่ลงท้าย .mp4 หรือ .webm ไม่ใช้ลิงก์ Storage ที่หมดอายุ",
              );
              return;
            }
            const applied = await player.command("paused", 0, {
              provider: "html5",
              ref,
              ...(title.trim() ? { title: title.trim() } : {}),
            });
            if (applied) setSourceOpen(false);
            else setFormError("บันทึกไม่สำเร็จ ตรวจสอบสถานะห้องและสิทธิ์ก่อนลองอีกครั้ง");
          }}
        >
          <label htmlFor={`source-${room.id}`}>ลิงก์วิดีโอ HTML5</label>
          <input
            id={`source-${room.id}`}
            type="url"
            required
            value={url}
            maxLength={2048}
            placeholder="https://example.com/video.mp4"
            onChange={(event) => setUrl(event.target.value)}
          />
          <label htmlFor={`title-${room.id}`}>ชื่อวิดีโอ (ไม่บังคับ)</label>
          <input
            id={`title-${room.id}`}
            value={title}
            maxLength={120}
            onChange={(event) => setTitle(event.target.value)}
          />
          <label className="checkbox-label">
            <input
              type="checkbox"
              checked={rights}
              onChange={(event) => setRights(event.target.checked)}
            />
            ฉันมีสิทธิ์ใช้งานและแชร์วิดีโอนี้กับสมาชิกในห้อง
          </label>
          <p className="small muted">
            เบราว์เซอร์แต่ละคนจะติดต่อผู้ให้บริการวิดีโอโดยตรง ผู้ให้บริการอาจเห็น IP ของคุณ ·
            ยังไม่รองรับอัปโหลดในขั้นนี้
          </p>
          {formError && (
            <p role="alert" className="error-text">
              {formError}
            </p>
          )}
          <Button type="submit" disabled={!canControl || player.busy}>
            {player.busy ? "กำลังบันทึก…" : "ใช้วิดีโอนี้"}
          </Button>
        </form>
      </Modal>
    </section>
  );
}
