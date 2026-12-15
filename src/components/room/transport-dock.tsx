"use client";
import Image from "next/image";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
  MonitorPlay,
  Power,
  SkipForward,
  Music2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { playbackTime } from "./playback-controls";
import { youtubeThumbnail } from "@/lib/youtube/contracts";
import type { PlaybackState } from "@/lib/player/state";
import styles from "./live-room.module.css";
export function TransportDock({
  source,
  playing,
  localPlaying,
  localStatus,
  position,
  duration,
  canControl,
  ready,
  busy,
  audio,
  connected,
  canNext,
  onToggle,
  onSeek,
  onAudio,
  onFullscreen,
  onShowPlayer,
  onDisconnect,
  onNext,
}: {
  source: PlaybackState["source"];
  playing: boolean;
  localPlaying: boolean;
  localStatus: string;
  position: number;
  duration: number;
  canControl: boolean;
  ready: boolean;
  busy: boolean;
  audio: { volume: number; muted: boolean };
  connected: boolean;
  canNext: boolean;
  onToggle: () => void;
  onSeek: (position: number) => Promise<boolean>;
  onAudio: (volume: number, muted: boolean) => void;
  onFullscreen: () => void;
  onShowPlayer: () => void;
  onDisconnect: () => void;
  onNext: () => void;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const gesture = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  const disabled = !canControl || !ready || busy;
  async function seek(value: number) {
    if (timer.current) clearTimeout(timer.current);
    const id = ++gesture.current;
    try {
      if (!disabled && duration > 0)
        await onSeek(Math.max(0, Math.min(value, duration)));
    } finally {
      if (mounted.current && id === gesture.current) setDraft(null);
    }
  }
  return (
    <section className={styles.transportDock} aria-label="แถบควบคุมทั้งห้อง">
      <div className={styles.dockSide}>
        <Button
          size="icon"
          variant="ghost"
          aria-label={connected ? "หยุดเชื่อมต่อ YouTube" : "เชื่อมต่อ YouTube อีกครั้ง"}
          onClick={onDisconnect}
          disabled={!source}
        >
          <Power size={18} aria-hidden="true" />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          aria-label={audio.muted ? "เปิดเสียงเฉพาะเครื่อง" : "ปิดเสียงเฉพาะเครื่อง"}
          onClick={() => onAudio(audio.volume, !audio.muted)}
          disabled={!ready}
        >
          <>
            {audio.muted ? (
              <VolumeX size={18} aria-hidden="true" />
            ) : (
              <Volume2 size={18} aria-hidden="true" />
            )}
          </>
        </Button>
      </div>
      <div className={styles.dockMain} role="group" aria-label="ควบคุมวิดีโอ">
        <input
          className={styles.dockSeek}
          style={
            {
              "--progress": `${duration > 0 ? Math.max(0, Math.min(100, ((draft ?? position) / duration) * 100)) : 0}%`,
            } as CSSProperties
          }
          type="range"
          min={0}
          max={duration || 0}
          step={0.1}
          value={Math.min(draft ?? position, duration || 0)}
          disabled={disabled || !duration}
          aria-label="กรอวิดีโอ"
          aria-valuetext={`${playbackTime(draft ?? position)} จาก ${playbackTime(duration)}`}
          onChange={(event) => setDraft(Number(event.target.value))}
          onPointerDown={(event) => {
            if (timer.current) clearTimeout(timer.current);
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerUp={(event) => {
            void seek(Number(event.currentTarget.value));
          }}
          onPointerCancel={() => {
            gesture.current++;
            if (timer.current) clearTimeout(timer.current);
            setDraft(null);
          }}
          onKeyDown={() => {
            if (timer.current) clearTimeout(timer.current);
          }}
          onKeyUp={(event) => {
            if (
              ![
                "ArrowLeft",
                "ArrowRight",
                "ArrowUp",
                "ArrowDown",
                "Home",
                "End",
                "PageUp",
                "PageDown",
              ].includes(event.key)
            )
              return;
            if (timer.current) clearTimeout(timer.current);
            const value = Number(event.currentTarget.value);
            timer.current = setTimeout(() => {
              void seek(value);
            }, 400);
          }}
        />
        <div className={styles.dockTrack}>
          {source?.provider === "youtube" &&
          /^[A-Za-z0-9_-]{11}$/.test(source.ref) ? (
            <Image
              src={youtubeThumbnail(source.ref)}
              width={72}
              height={48}
              alt=""
              unoptimized
            />
          ) : (
            <Music2 size={28} aria-hidden="true" />
          )}
          <div>
            <p>
              {source?.title ||
                (source ? "วิดีโอของห้อง" : "เลือกเพลงจาก YouTube แล้วกดเข้าคิว")}
            </p>
            <span>
              {playbackTime(draft ?? position)} / {playbackTime(duration)}
              {!canControl && " · เจ้าของห้องควบคุม"}
            </span>
            {playing && !localPlaying && (
              <span role="status" className={styles.dockLocalStatus}>
                เครื่องนี้ยังไม่เล่น · {localStatus || "รอตัวเล่นพร้อม"}
              </span>
            )}
          </div>
        </div>
        <Button
          className={styles.dockPlay}
          size="icon"
          aria-label={playing ? "หยุดทั้งห้อง" : "เล่นทั้งห้อง"}
          disabled={disabled}
          onClick={onToggle}
        >
          {playing ? (
            <Pause fill="currentColor" aria-hidden="true" />
          ) : (
            <Play fill="currentColor" aria-hidden="true" />
          )}
        </Button>
        <div className={styles.dockActions}>
          <Button
            size="icon"
            variant="ghost"
            aria-label="กลับไปที่ตัวเล่น YouTube"
            onClick={onShowPlayer}
            disabled={!source}
          >
            <MonitorPlay size={19} aria-hidden="true" />
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label="เล่นเพลงถัดไป"
            disabled={!canControl || busy || !canNext}
            onClick={onNext}
          >
            <SkipForward size={18} aria-hidden="true" />
          </Button>
          <input
            className={styles.dockVolume}
            type="range"
            min={0}
            max={100}
            step={1}
            value={audio.muted ? 0 : audio.volume}
            aria-label="ระดับเสียงเฉพาะเครื่อง"
            disabled={!ready}
            onChange={(event) => onAudio(Number(event.target.value), false)}
          />
          <span className={styles.dockProvider}>YouTube</span>
        </div>
      </div>
      <div className={styles.dockSide}>
        <Button
          size="icon"
          variant="ghost"
          aria-label="เต็มจอตัวเล่น"
          disabled={!source}
          onClick={onFullscreen}
        >
          <Maximize size={19} aria-hidden="true" />
        </Button>
      </div>
    </section>
  );
}
