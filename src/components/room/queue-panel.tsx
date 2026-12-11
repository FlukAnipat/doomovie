"use client";
import { ListMusic, SkipForward, Trash2, Music2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { QueueItem } from "@/lib/room/queue";
import styles from "./live-room.module.css";
export function QueuePanel({
  items,
  canControl,
  busy,
  error,
  notice,
  onNext,
  onRemove,
}: {
  items: QueueItem[];
  canControl: boolean;
  busy: boolean;
  error: string;
  notice: string;
  onNext: () => Promise<boolean>;
  onRemove: (id: string) => Promise<boolean>;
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
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className={styles.queueNotice} role="status">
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
              <div>
                <p>{item.source.title || `YouTube · ${item.source.ref}`}</p>
                <span>รอเล่น · YouTube</span>
              </div>
              <Button
                size="icon"
                variant="ghost"
                aria-label={`ลบ ${item.source.title || item.source.ref} ออกจากคิว`}
                disabled={!canControl || busy}
                onClick={() => {
                  void onRemove(item.id);
                }}
              >
                <Trash2 size={15} aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ol>
      )}
      <footer>ทุกคนเห็นคิวเดียวกัน · เล่นต่ออัตโนมัติเมื่อเจ้าของห้องดูจนจบ</footer>
    </section>
  );
}
