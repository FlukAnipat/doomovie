"use client";
import { useEffect, useState } from "react";
import type { z } from "zod";
import { dailyMusic, type dailyMusicSchema } from "@/lib/account/daily-music";
import { Button } from "@/components/ui/button";
import styles from "./rewards.module.css";

export function DailyMusic() {
  const [data, setData] = useState<z.infer<typeof dailyMusicSchema> | null>(
    null,
  );
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    let busy = false;
    async function refresh() {
      if (busy || document.hidden || abort.signal.aborted) return;
      busy = true;
      try {
        const result = await dailyMusic(
          AbortSignal.any([abort.signal, AbortSignal.timeout(8000)]),
        );
        if (!abort.signal.aborted) {
          setData(result);
          setError("");
        }
      } catch {
        if (!abort.signal.aborted) {
          setData(null);
          setError("โหลดภารกิจไม่สำเร็จ กรุณาลองใหม่");
        }
      } finally {
        busy = false;
      }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15000);
    const focus = () => void refresh();
    window.addEventListener("focus", focus);
    return () => {
      abort.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", focus);
    };
  }, [retry]);
  return (
    <section className={styles.musicMissions} aria-label="ภารกิจเพลงประจำวัน">
      <h3>ภารกิจเพลงวันนี้</h3>
      <p>เปลี่ยนเป้าหมายเวลา 00:00 น. ตามเวลาไทย · ไม่มีเหรียญหรือ XP ผูกกับยอดฟัง</p>
      {error ? (
        <>
          <p role="alert">{error}</p>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setRetry((value) => value + 1)}
          >
            โหลดภารกิจใหม่
          </Button>
        </>
      ) : !data ? (
        <p role="status">กำลังโหลดภารกิจ…</p>
      ) : (
        <>
          <Mission
            label="ฟังเพลงอย่างน้อย 3 เพลง"
            value={data.listened}
            target={data.listenTarget}
          />
          <Mission
            label={`เพิ่มเพลงเข้าคิวอย่างน้อย ${data.enqueueTarget} เพลง`}
            value={data.enqueued}
            target={data.enqueueTarget}
          />
          <small>
            นับเพลงไม่ซ้ำต่อวัน เพลงต้องเล่นจบในห้องที่คุณอยู่ตั้งแต่เริ่มอย่างน้อย 1 นาที ไม่รวมกดข้าม
            ทั้งนี้ไม่ยืนยันการเปิดเสียงหรือการฟังจริง
          </small>
        </>
      )}
    </section>
  );
}
function Mission({
  label,
  value,
  target,
}: {
  label: string;
  value: number;
  target: number;
}) {
  return (
    <article className={styles.musicMission}>
      <div>
        <strong>{label}</strong>
        <span>{value >= target ? "สำเร็จแล้ว" : `${value} / ${target}`}</span>
      </div>
      <progress
        max={target}
        value={Math.min(value, target)}
        aria-label={label}
      />
    </article>
  );
}
