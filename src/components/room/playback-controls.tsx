"use client";

import { useEffect, useRef, useState } from "react";
import {
  LoaderCircle,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import styles from "./live-room.module.css";

export function playbackTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const value = Math.floor(seconds);
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor((value % 3600) / 60);
  const tail = `${String(minutes).padStart(hours ? 2 : 1, "0")}:${String(value % 60).padStart(2, "0")}`;
  return hours ? `${hours}:${tail}` : tail;
}

export function PlaybackControls({
  playing,
  position,
  duration,
  canControl,
  ready,
  busy,
  muted,
  fullscreen,
  onToggle,
  onSeek,
  onMute,
  onFullscreen,
  youtube = false,
}: {
  playing: boolean;
  position: number;
  duration: number;
  canControl: boolean;
  ready: boolean;
  busy: boolean;
  muted: boolean;
  fullscreen: boolean;
  youtube?: boolean;
  onToggle: () => void;
  onSeek: (position: number) => Promise<boolean>;
  onMute: () => void;
  onFullscreen: () => void;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  const keyboardTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const gesture = useRef(0);
  const mounted = useRef(true);
  const disabled = !canControl || !ready || busy;
  const ended = duration > 0 && position >= duration - 0.05;
  const shownPosition = Math.min(draft ?? position, duration || 0);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(keyboardTimer.current);
    };
  }, []);

  async function seek(value: number) {
    clearTimeout(keyboardTimer.current);
    const current = ++gesture.current;
    try {
      if (!disabled && duration > 0)
        await onSeek(Math.max(0, Math.min(value, duration)));
    } finally {
      if (mounted.current && current === gesture.current) setDraft(null);
    }
  }
  return (
    <div
      className={styles.playbackControls}
      role="group"
      aria-label="ควบคุมวิดีโอ"
    >
      <input
        className={styles.seekBar}
        type="range"
        aria-label="กรอวิดีโอ"
        aria-valuetext={`${playbackTime(shownPosition)} จาก ${playbackTime(duration)}`}
        min={0}
        max={duration || 0}
        step={0.1}
        value={shownPosition}
        disabled={disabled || !duration}
        onChange={(event) => setDraft(Number(event.target.value))}
        onPointerDown={(event) => {
          clearTimeout(keyboardTimer.current);
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerUp={(event) => {
          void seek(Number(event.currentTarget.value));
        }}
        onPointerCancel={() => {
          gesture.current++;
          clearTimeout(keyboardTimer.current);
          setDraft(null);
        }}
        onKeyDown={() => clearTimeout(keyboardTimer.current)}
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
          const value = Number(event.currentTarget.value);
          clearTimeout(keyboardTimer.current);
          keyboardTimer.current = setTimeout(() => {
            void seek(value);
          }, 400);
        }}
      />
      <div className={styles.controlRow}>
        <Button
          className={styles.mediaButton}
          variant="ghost"
          size="icon"
          aria-label={
            youtube
              ? playing && !ended
                ? "หยุดทั้งห้อง"
                : "เล่นทั้งห้อง"
              : playing && !ended
                ? "หยุดวิดีโอ"
                : "เล่นวิดีโอ"
          }
          title={ended ? "เล่นอีกครั้ง" : playing ? "หยุด" : "เล่น"}
          disabled={disabled}
          onClick={onToggle}
        >
          {busy ? (
            <LoaderCircle
              className="animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
          ) : ended ? (
            <RotateCcw aria-hidden="true" />
          ) : playing ? (
            <Pause fill="currentColor" aria-hidden="true" />
          ) : (
            <Play fill="currentColor" aria-hidden="true" />
          )}
          {youtube && (
            <span>{playing && !ended ? "หยุดทั้งห้อง" : "เล่นทั้งห้อง"}</span>
          )}
        </Button>
        {!youtube && (
          <Button
            className={styles.mediaButton}
            variant="ghost"
            size="icon"
            aria-label={muted ? "เปิดเสียง" : "ปิดเสียง"}
            onClick={onMute}
          >
            {muted ? (
              <VolumeX aria-hidden="true" />
            ) : (
              <Volume2 aria-hidden="true" />
            )}
          </Button>
        )}
        <span className={styles.playbackTime}>
          {playbackTime(draft ?? position)}
          <span> / {playbackTime(duration)}</span>
        </span>
        <span className={styles.controlSpacer} />
        {!canControl && (
          <span className={styles.controlRole}>เจ้าของห้องควบคุม</span>
        )}
        {!youtube && (
          <Button
            className={styles.mediaButton}
            variant="ghost"
            size="icon"
            aria-label={fullscreen ? "ออกจากเต็มจอ" : "เต็มจอ"}
            onClick={onFullscreen}
          >
            {fullscreen ? (
              <Minimize aria-hidden="true" />
            ) : (
              <Maximize aria-hidden="true" />
            )}
          </Button>
        )}
      </div>
    </div>
  );
}
