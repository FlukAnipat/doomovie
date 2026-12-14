"use client";
import { useEffect, useState } from "react";
import { DoorOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { readRoomCreationCount } from "@/lib/account/room-stats";
import styles from "./account.module.css";

export function RoomCreationStat({ userId }: { userId: string }) {
  const [view, setView] = useState<{
    userId: string;
    count: number | null;
    error: string;
  } | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    void readRoomCreationCount()
      .then((count) => {
        if (active) setView({ userId, count, error: "" });
      })
      .catch((error: unknown) => {
        if (active)
          setView({
            userId,
            count: null,
            error: error instanceof Error ? error.message : "โหลดสถิติไม่สำเร็จ",
          });
      });
    return () => {
      active = false;
    };
  }, [userId, attempt]);
  const current = view?.userId === userId ? view : null;
  return (
    <div
      className={styles.roomCreationStat}
      aria-label="สถิติการสร้างห้อง"
      role="status"
    >
      <span className={styles.roomStatIcon}>
        <DoorOpen size={19} aria-hidden="true" />
      </span>
      <div>
        {current?.error ? (
          <>
            <p>{current.error}</p>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setView(null);
                setAttempt((value) => value + 1);
              }}
            >
              ลองโหลดสถิติใหม่
            </Button>
          </>
        ) : current?.count != null ? (
          <>
            <p>
              คุณสร้างห้องแล้ว{" "}
              <strong>{current.count.toLocaleString("th-TH")} ห้อง</strong>
            </p>
            <small>นับสะสมตามบัญชีนี้ จากข้อมูลที่ระบบบันทึกไว้</small>
          </>
        ) : (
          <p>กำลังโหลดจำนวนห้องที่คุณสร้าง…</p>
        )}
      </div>
    </div>
  );
}
