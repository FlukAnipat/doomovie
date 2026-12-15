"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  startPlaybackDiagnostics,
  stopPlaybackDiagnostics,
  clearPlaybackDiagnostics,
  playbackDiagnosticReport,
  recordPlaybackDiagnostic,
} from "@/lib/player/playback-diagnostics";
import styles from "./live-room.module.css";

export function PlaybackDiagnostics() {
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const changed = () => recordPlaybackDiagnostic("visibility");
    document.addEventListener("visibilitychange", changed);
    return () => {
      document.removeEventListener("visibilitychange", changed);
      clearPlaybackDiagnostics();
    };
  }, []);
  return (
    <details className={styles.playbackDiagnostics}>
      <summary>ตรวจปัญหาเสียง</summary>
      <p>
        กดเริ่มตรวจ แล้วใช้งานตามปกติจนเพลงเปลี่ยนและเสียงหาย จากนั้นกลับมาหยุดตรวจ
        ข้อมูลอยู่ในหน้านี้เท่านั้น ไม่มีรหัสผ่าน ข้อมูลบัญชี หรือการส่งอัตโนมัติ
      </p>
      <div>
        <Button
          size="sm"
          variant="outline"
          disabled={running}
          onClick={() => {
            startPlaybackDiagnostics();
            setRunning(true);
            setReport("");
            setNotice("");
          }}
        >
          เริ่มตรวจเสียง
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!running}
          onClick={() => {
            stopPlaybackDiagnostics();
            setRunning(false);
            setReport(playbackDiagnosticReport());
          }}
        >
          หยุดและดูผลตรวจ
        </Button>
      </div>
      {running && (
        <p role="status">
          กำลังบันทึกเหตุการณ์ ไม่เปลี่ยนเพลงหรือคิว และไม่เปิดสิทธิ์เล่นเบื้องหลัง
        </p>
      )}
      {report && (
        <>
          <label>
            ผลตรวจเสียง
          <textarea aria-label="ผลตรวจเสียง" readOnly value={report} rows={8} />
          </label>
          <Button
            size="sm"
            variant="outline"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(report);
                setNotice("คัดลอกผลตรวจแล้ว");
              } catch {
                setNotice("คัดลอกไม่สำเร็จ เลือกข้อความในช่องผลตรวจแล้วคัดลอกเองได้");
              }
            }}
          >
            คัดลอกผลตรวจเสียง
          </Button>
        </>
      )}
      {notice && <p role="status">{notice}</p>}
    </details>
  );
}
