"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { z } from "zod";
import { AccountGate } from "./account-gate";
import { ProfileButton } from "./profile-button";
import { Brand } from "@/components/ui/brand";
import { Button } from "@/components/ui/button";
import {
  statisticsRpc,
  statisticsSchema,
  preferencesSchema,
} from "@/lib/account/statistics";
import styles from "./statistics.module.css";

export function MemberStatistics() {
  return (
    <AccountGate next="/statistics">{() => <StatisticsContent />}</AccountGate>
  );
}
function StatisticsContent() {
  const [data, setData] = useState<z.infer<typeof statisticsSchema> | null>(
    null,
  );
  const [offset, setOffset] = useState(0);
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState("");
  const [genre, setGenre] = useState<string | null>(null);
  const [artist, setArtist] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    let busy = false;
    async function load() {
      if (busy || abort.signal.aborted) return;
      busy = true;
      try {
        const result = statisticsSchema.parse(
          await statisticsRpc(
            "member_statistics",
            { p_offset: offset },
            AbortSignal.any([abort.signal, AbortSignal.timeout(8000)]),
          ),
        );
        if (!abort.signal.aborted) {
          setData(result);
          setError("");
        }
      } catch (cause) {
        if (!abort.signal.aborted) {
          setData(null);
          setError(cause instanceof Error ? cause.message : "โหลดสถิติไม่สำเร็จ");
        }
      } finally {
        busy = false;
      }
    }
    void load();
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, 15000);
    return () => {
      abort.abort();
      window.clearInterval(timer);
    };
  }, [offset, retry]);
  async function save() {
    if (saving) return;
    setSaving(true);
    setNotice("");
    try {
      const args = preferencesSchema.parse({
        p_genre: genre ?? data?.preferences.genre ?? "",
        p_artist: artist ?? data?.preferences.artist ?? "",
      });
      await statisticsRpc(
        "save_music_preferences",
        args,
        AbortSignal.timeout(8000),
      );
      setNotice("บันทึกความชอบแล้ว");
      setRetry((value) => value + 1);
    } catch {
      setNotice("บันทึกไม่สำเร็จ ตรวจข้อมูลแล้วลองใหม่");
    } finally {
      setSaving(false);
    }
  }
  function move(next: number) {
    setData(null);
    setOffset(next);
  }
  return (
    <div className={`page-container ${styles.page}`}>
      <header className="site-header">
        <Brand href="/lobby" />
        <ProfileButton />
      </header>
      <main id="main-content">
        <Link href="/lobby">กลับหน้าหลัก</Link>
        <h1>สถิติสมาชิก</h1>
        <p>เวลาใช้แอปและกิจกรรมเพลงสะสมของสมาชิกทั้งหมด · เรียงตามเวลาใช้งาน</p>
        <p className={styles.note}>
          เริ่มนับหลังเปิดระบบสถิติ ไม่ย้อนหลัง · เวลาแสดงหน้าแอปโดยประมาณ ไม่ใช่เวลาฟัง ·
          เพลงนับเมื่อห้องเล่นจบ ไม่รวมกดข้ามหรือเพลงซ้ำในวันเดียวกัน
        </p>
        {error ? (
          <div role="alert">
            <p>{error}</p>
            <Button
              variant="outline"
              onClick={() => setRetry((value) => value + 1)}
            >
              โหลดสถิติใหม่
            </Button>
          </div>
        ) : !data ? (
          <p role="status">กำลังโหลดสถิติ…</p>
        ) : (
          <>
            <p>สมาชิกทั้งหมด {data.total.toLocaleString("th-TH")} คน</p>
            <div
              className={styles.tableWrap}
              tabIndex={0}
              role="region"
              aria-label="สถิติการใช้งานสมาชิก"
            >
              <table>
                <thead>
                  <tr>
                    <th>สมาชิก</th>
                    <th>ใช้งานแอป</th>
                    <th>เพลงที่เล่นจบ</th>
                    <th>แนวเพลงที่ชอบ</th>
                    <th>ศิลปินที่ชอบ</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((item, index) => (
                    <tr key={`${offset}:${index}`}>
                      <th scope="row">
                        {item.displayName}
                        {item.self && <small>คุณ</small>}
                      </th>
                      <td>
                        {(item.seconds / 3600).toLocaleString("th-TH", {
                          maximumFractionDigits: 1,
                        })}{" "}
                        ชม.
                      </td>
                      <td>{item.songs.toLocaleString("th-TH")} เพลง</td>
                      <td>{item.genre || "ยังไม่มีข้อมูล"}</td>
                      <td>{item.artist || "ยังไม่มีข้อมูล"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <nav className={styles.pagination} aria-label="หน้าสถิติสมาชิก">
              <Button
                variant="outline"
                disabled={offset === 0}
                onClick={() => move(Math.max(0, offset - 25))}
              >
                ก่อนหน้า
              </Button>
              <span>หน้า {Math.floor(offset / 25) + 1}</span>
              <Button
                variant="outline"
                disabled={offset + 25 >= data.total || offset >= 100000}
                onClick={() => move(offset + 25)}
              >
                ถัดไป
              </Button>
            </nav>
            <form
              className={styles.preferences}
              onSubmit={(event) => {
                event.preventDefault();
                void save();
              }}
            >
              <h2>ความชอบของฉัน</h2>
              <p>
                ข้อมูลที่คุณระบุเอง แสดงให้สมาชิกเห็น ไม่วิเคราะห์หรือเดาจากชื่อวิดีโอ
                เว้นว่างเพื่อลบข้อมูลได้
              </p>
              <label>
                แนวเพลงที่ชอบ
                <input
                  value={genre ?? data.preferences.genre}
                  maxLength={40}
                  onChange={(event) => setGenre(event.target.value)}
                  placeholder="เช่น ป๊อป / ร็อก"
                />
              </label>
              <label>
                ศิลปินที่ชอบ
                <input
                  value={artist ?? data.preferences.artist}
                  maxLength={80}
                  onChange={(event) => setArtist(event.target.value)}
                />
              </label>
              <Button type="submit" disabled={saving}>
                {saving ? "กำลังบันทึก…" : "บันทึกความชอบ"}
              </Button>
              {notice && <p role="status">{notice}</p>}
            </form>
          </>
        )}
      </main>
    </div>
  );
}
