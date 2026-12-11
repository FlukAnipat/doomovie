"use client";

import { useEffect, useRef, useState } from "react";
import { YouTubeAdapter } from "@/lib/player/youtube-adapter";
import styles from "@/components/room/live-room.module.css";

export function YouTubePreview({
  videoId,
  onPlayable,
}: {
  videoId: string;
  onPlayable: (playable: boolean) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [message, setMessage] = useState("กำลังเตรียม YouTube…");
  useEffect(() => {
    if (!host.current) return;
    const controller = new AbortController();
    const adapter = new YouTubeAdapter(host.current, () => {
      if (controller.signal.aborted) return;
      const error = adapter.failure();
      const snapshot = adapter.snapshot();
      if (error) {
        setMessage(error);
        onPlayable(false);
      } else if (snapshot.playing) {
        setMessage("เล่นตัวอย่างผ่านแล้ว · พร้อมโหลดเข้าห้อง");
        onPlayable(true);
      }
    });
    const action = {
      token: 1,
      signal: controller.signal,
      isCurrent: () => !controller.signal.aborted,
    };
    void adapter
      .load({ provider: "youtube", ref: videoId }, action)
      .then(() => {
        if (!controller.signal.aborted)
          setMessage("กดเล่นที่ตัวเล่น YouTube เพื่อยืนยันว่าเปิดได้ ก่อนโหลดเข้าห้อง");
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setMessage(
            error instanceof Error ? error.message : "เปิด YouTube ไม่สำเร็จ",
          );
          onPlayable(false);
        }
      });
    const hidden = () => {
      if (document.visibilityState !== "visible")
        void adapter.pause(action).catch(() => {});
    };
    document.addEventListener("visibilitychange", hidden);
    return () => {
      controller.abort();
      adapter.dispose();
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [videoId, onPlayable]);
  return (
    <section aria-label="ตัวอย่าง YouTube">
      <div className={styles.youtubeFrame} ref={host} />
      <p className="small muted" role="status">
        {message}
      </p>
    </section>
  );
}
