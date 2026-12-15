"use client";
import { ListMusic, SkipForward, X, Music2, Shuffle } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { QueueItem, QueueCurrent } from "@/lib/room/queue";
import styles from "./live-room.module.css";
import Image from "next/image";
import type { PlaybackState } from "@/lib/player/state";
import { youtubeThumbnail } from "@/lib/youtube/contracts";
import { playbackTime } from "./playback-controls";
import { RoomPerson } from "./room-people";
export function QueuePanel({
  items,
  canControl,
  busy,
  error,
  notice,
  onNext,
  onRemove,
  current,
  playing,
  duration,
  self,
  attribution,
  onDismiss,
  randomEnabled,
  randomBusy,
  randomAvailable,
  randomError,
  onRandomToggle,
  onRandomRetry,
}: {
  items: QueueItem[];
  canControl: boolean;
  busy: boolean;
  error: string;
  notice: string;
  onNext: () => Promise<boolean>;
  onRemove: (id: string) => Promise<boolean>;
  current: PlaybackState["source"];
  playing: boolean;
  duration: number;
  self: string;
  attribution: QueueCurrent;
  onDismiss: () => Promise<boolean>;
  randomEnabled: boolean;
  randomBusy: boolean;
  randomAvailable: boolean;
  randomError: string;
  onRandomToggle: () => void;
  onRandomRetry: () => void;
}) {
  return (
    <section className={styles.queuePanel} aria-label="คิววิดีโอของห้อง">
      <header>
        <h2>
          <ListMusic size={18} aria-hidden="true" />
          คิวของห้อง <span>{items.length}/50</span>
        </h2>
        <Button
          size="sm"
          variant="ghost"
          disabled={!canControl || busy || !items.length}
          onClick={() => {
            void onNext();
          }}
        >
          <SkipForward size={15} aria-hidden="true" />
          เล่นถัดไป
        </Button>
      </header>
      <div className={styles.randomControls}>
        <Button
          size="sm"
          variant={randomEnabled ? "outline" : "ghost"}
          aria-pressed={randomEnabled}
          disabled={!randomAvailable || randomBusy}
          onClick={onRandomToggle}
        >
          <Shuffle size={14} aria-hidden="true" />
          สุ่มเพลงต่อ
        </Button>
        <span>
          {randomBusy
            ? "กำลังสุ่มเพลง…"
            : randomEnabled
              ? "เมื่อคิวหมด สุ่มเพิ่มครั้งละ 3 เพลง"
              : "เปิดเพื่อสุ่มเพลงหลังคิวหมด"}
        </span>
        {randomError && (
          <>
            <p role="alert">{randomError}</p>
            <Button
              size="sm"
              variant="outline"
              disabled={randomBusy}
              onClick={onRandomRetry}
            >
              ลองสุ่มใหม่
            </Button>
          </>
        )}
      </div>
      {current?.provider === "youtube" && (
        <div className={styles.queueCurrent}>
          {/^[A-Za-z0-9_-]{11}$/.test(current.ref) && (
            <Image
              src={youtubeThumbnail(current.ref)}
              alt=""
              width={96}
              height={54}
              unoptimized
            />
          )}
          <div>
            <p>{current.title || `YouTube · ${current.ref}`}</p>
            <span>{playing ? "กำลังเล่น" : "หยุดชั่วคราว"} · YouTube</span>
            <span className={styles.queueAdder}>
              เพิ่มโดย{" "}
              <RoomPerson
                userId={attribution?.addedBy ?? null}
                fallback={attribution?.addedName || "ไม่ทราบผู้เพิ่ม (รายการเดิม)"}
              />
              {attribution?.addedBy === self && " · คุณ"}
            </span>
          </div>
          <time>{playbackTime(duration)}</time>
          <Button
            size="icon"
            variant="ghost"
            aria-label="นำเพลงปัจจุบันออก"
            title="นำเพลงปัจจุบันออก แล้วเล่นคิวถัดไป"
            disabled={!canControl || busy}
            onClick={() => {
              void onDismiss();
            }}
          >
            <X size={17} aria-hidden="true" />
          </Button>
        </div>
      )}
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p
          className={styles.queueNotice}
          role="status"
          data-compact={items.length > 0}
        >
          {notice}
        </p>
      )}
      {!items.length ? (
        <div className={styles.queueEmpty}>
          <Music2 size={24} aria-hidden="true" />
          <p>เพิ่มเพลงที่อยากฟังไปด้วยกัน</p>
          <span>เลือกจาก YouTube หรือวางลิงก์แล้วกดเข้าคิว</span>
        </div>
      ) : (
        <ol>
          {items.map((item, index) => (
            <li key={item.id}>
              <span className={styles.queueNumber}>
                {String(index + 1).padStart(2, "0")}
              </span>
              <Image
                src={youtubeThumbnail(item.source.ref)}
                alt=""
                width={80}
                height={45}
                unoptimized
              />
              <div>
                <p>{item.source.title || `YouTube · ${item.source.ref}`}</p>
                <span className={styles.queueAdder}>
                  เพิ่มโดย{" "}
                  <RoomPerson
                    userId={item.addedBy ?? null}
                    fallback={item.addedName || "ไม่ทราบผู้เพิ่ม (รายการเดิม)"}
                  />
                  {item.addedBy === self && " · คุณ"}
                </span>
              </div>
              <Button
                size="icon"
                variant="ghost"
                aria-label={`ลบ ${item.source.title || item.source.ref} ออกจากคิว`}
                disabled={(!canControl && item.addedBy !== self) || busy}
                onClick={() => {
                  void onRemove(item.id);
                }}
              >
                <X size={17} aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ol>
      )}
      <footer>
        <strong>{items.length} รอเล่น</strong>
        <span>ทุกคนเห็นคิวเดียวกัน · สูงสุด 50 วิดีโอ</span>
      </footer>
    </section>
  );
}
